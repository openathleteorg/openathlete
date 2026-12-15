import { subject } from '@casl/ability';

import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { AthleteMetric, MetricType } from '@openathlete/database';
import {
  BULK_UNDO_MINUTES,
  BulkCellStatus,
  BulkLatestDto,
  BulkMeasuresResultDto,
  Feature,
  SaveBulkMeasuresDto,
  parseCustomMetricKey,
} from '@openathlete/shared';

import { FtpChangedEvent, HeartRateProfileChangedEvent } from 'src/events';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { CaslAbilityFactory } from 'src/modules/auth/services/casl-ability.factory';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';

const DAY_MS = 24 * 3600 * 1000;
const dayKey = (date: Date) => date.toISOString().slice(0, 10);

type Cell = SaveBulkMeasuresDto['cells'][number];
type Planned = Cell & {
  customMetricId: number | null;
  previousValue: number | null;
  previousSource: AthleteMetric['source'];
};

/**
 * A coach types a session's measurements for a squad at once: every cell
 * is checked on its own, then all are written in one transaction, and kept
 * a day so the coach can undo the whole entry.
 */
@Injectable()
export class BulkMeasuresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
    private readonly features: FeatureAccessService,
    @Optional() private readonly eventEmitter?: EventEmitter2,
  ) {}

  async save(
    user: AuthUser,
    { date, overwriteDevice, cells }: SaveBulkMeasuresDto,
    now = new Date(),
  ): Promise<BulkMeasuresResultDto> {
    await this.features.assertAsCoach(user.userId, Feature.COACH_BULK_MEASURES);
    const day = new Date(`${date}T00:00:00.000Z`);
    if (day.getTime() > now.getTime() + DAY_MS) {
      throw new BadRequestException('Date in the future');
    }
    const ability = await this.abilities.getFor({ user });
    const athleteIds = [...new Set(cells.map((cell) => cell.athleteId))];
    const customIds = [
      ...new Set(cells.flatMap((cell) => parseCustomMetricKey(cell.key) ?? [])),
    ];
    const [links, owned, existing, existingCustom] = await Promise.all([
      this.prisma.coachAthlete.findMany({
        where: { userId: user.userId, athleteId: { in: athleteIds } },
        select: { athleteId: true },
      }),
      this.prisma.customMetric.findMany({
        where: {
          customMetricId: { in: customIds },
          coachUserId: user.userId,
          archivedAt: null,
        },
        select: { customMetricId: true },
      }),
      this.prisma.athleteMetric.findMany({
        where: { athleteId: { in: athleteIds }, date: day },
        select: { athleteId: true, type: true, value: true, source: true },
      }),
      this.prisma.customMetricValue.findMany({
        where: {
          athleteId: { in: athleteIds },
          customMetricId: { in: customIds },
          date: day,
        },
        select: { athleteId: true, customMetricId: true, value: true },
      }),
    ]);
    const linked = new Set(links.map((link) => link.athleteId));
    const ownedIds = new Set(owned.map((metric) => metric.customMetricId));
    const current = new Map<
      string,
      { value: number; source: AthleteMetric['source'] }
    >();
    for (const row of existing) {
      current.set(`${row.athleteId}|${row.type}`, row);
    }
    for (const row of existingCustom) {
      current.set(`${row.athleteId}|custom:${row.customMetricId}`, {
        value: row.value,
        source: null,
      });
    }

    const results: BulkMeasuresResultDto['cells'] = [];
    const planned: Planned[] = [];
    const seen = new Set<string>();
    for (const cell of cells) {
      const id = `${cell.athleteId}|${cell.key}`;
      // The same cell twice: the last one typed wins
      if (seen.has(id)) {
        const index = planned.findIndex(
          (entry) => `${entry.athleteId}|${entry.key}` === id,
        );
        if (index >= 0)
          planned[index] = { ...planned[index], value: cell.value };
        continue;
      }
      seen.add(id);
      const customMetricId = parseCustomMetricKey(cell.key);
      const allowed =
        customMetricId === null
          ? ability.can(
              'manage',
              subject('AthleteMetric', {
                athleteId: cell.athleteId,
              } as AthleteMetric),
            )
          : linked.has(cell.athleteId) && ownedIds.has(customMetricId);
      const before = current.get(id);
      const status: BulkCellStatus = !allowed
        ? 'forbidden'
        : before?.value === cell.value
          ? 'unchanged'
          : before?.source && !overwriteDevice
            ? 'device'
            : 'saved';
      results.push({ athleteId: cell.athleteId, key: cell.key, status });
      if (status === 'saved') {
        planned.push({
          ...cell,
          customMetricId,
          previousValue: before?.value ?? null,
          previousSource: before?.source ?? null,
        });
      }
    }
    if (!planned.length) return { batchId: null, cells: results };

    const batch = await this.prisma.$transaction(async (tx) => {
      // A day is enough to undo: older copies of the values go
      await tx.metricBatch.deleteMany({
        where: { createdAt: { lt: new Date(now.getTime() - DAY_MS) } },
      });
      for (const cell of planned) {
        if (cell.customMetricId !== null) {
          await tx.customMetricValue.upsert({
            where: {
              customMetricId_athleteId_date: {
                customMetricId: cell.customMetricId,
                athleteId: cell.athleteId,
                date: day,
              },
            },
            create: {
              customMetricId: cell.customMetricId,
              athleteId: cell.athleteId,
              date: day,
              value: cell.value,
              enteredByUserId: user.userId,
            },
            update: { value: cell.value, enteredByUserId: user.userId },
          });
        } else {
          const type = cell.key as MetricType;
          await tx.athleteMetric.upsert({
            where: {
              athleteId_type_date: {
                athleteId: cell.athleteId,
                type,
                date: day,
              },
            },
            create: {
              athleteId: cell.athleteId,
              type,
              date: day,
              value: cell.value,
            },
            // A value typed in replaces the imported one: it is no longer theirs
            update: { value: cell.value, source: null },
          });
        }
      }
      return tx.metricBatch.create({
        data: {
          coachUserId: user.userId,
          date: day,
          createdAt: now,
          entries: {
            create: planned.map((cell) => ({
              athleteId: cell.athleteId,
              key: cell.key,
              value: cell.value,
              previousValue: cell.previousValue,
              previousSource: cell.previousSource,
            })),
          },
        },
        select: { metricBatchId: true },
      });
    });
    this.heartRateChanged(planned);
    this.ftpChanged(planned);
    return { batchId: batch.metricBatchId, cells: results };
  }

  /**
   * Puts back what the entry replaced, cell by cell, unless the value
   * changed since. Twice is the same as once.
   */
  async undo(
    coachUserId: number,
    metricBatchId: number,
    now = new Date(),
  ): Promise<{ restored: number }> {
    const batch = await this.prisma.metricBatch.findFirst({
      where: { metricBatchId, coachUserId },
      include: { entries: true },
    });
    if (!batch) throw new NotFoundException();
    if (batch.undoneAt) return { restored: 0 };
    if (
      now.getTime() - batch.createdAt.getTime() >
      BULK_UNDO_MINUTES * 60_000
    ) {
      throw new BadRequestException('UNDO_EXPIRED');
    }
    const day = batch.date;
    const restored = await this.prisma.$transaction(async (tx) => {
      // Claimed first: a second undo running at once finds it taken
      const claimed = await tx.metricBatch.updateMany({
        where: { metricBatchId, undoneAt: null },
        data: { undoneAt: now },
      });
      if (!claimed.count) return 0;
      let count = 0;
      for (const entry of batch.entries) {
        const customMetricId = parseCustomMetricKey(entry.key);
        if (customMetricId !== null) {
          const where = {
            customMetricId,
            athleteId: entry.athleteId,
            date: day,
            value: entry.value,
          };
          count +=
            entry.previousValue === null
              ? (await tx.customMetricValue.deleteMany({ where })).count
              : (
                  await tx.customMetricValue.updateMany({
                    where,
                    data: { value: entry.previousValue },
                  })
                ).count;
        } else {
          const where = {
            athleteId: entry.athleteId,
            type: entry.key as MetricType,
            date: day,
            value: entry.value,
            source: null,
          };
          count +=
            entry.previousValue === null
              ? (await tx.athleteMetric.deleteMany({ where })).count
              : (
                  await tx.athleteMetric.updateMany({
                    where,
                    data: {
                      value: entry.previousValue,
                      source: entry.previousSource,
                    },
                  })
                ).count;
        }
      }
      return count;
    });
    this.heartRateChanged(batch.entries);
    this.ftpChanged(batch.entries);
    return { restored };
  }

  /** The latest value of each measure, for the athletes the coach follows */
  async latest(coachUserId: number, keys: string[]): Promise<BulkLatestDto> {
    const links = await this.prisma.coachAthlete.findMany({
      where: { userId: coachUserId },
      select: { athleteId: true },
    });
    const athleteIds = links.map((link) => link.athleteId);
    const types = keys.filter(
      (key) => parseCustomMetricKey(key) === null,
    ) as MetricType[];
    const customIds = keys.flatMap((key) => parseCustomMetricKey(key) ?? []);
    const [metrics, custom] = await Promise.all([
      types.length
        ? this.prisma.athleteMetric.findMany({
            where: { athleteId: { in: athleteIds }, type: { in: types } },
            distinct: ['athleteId', 'type'],
            orderBy: [{ athleteId: 'asc' }, { type: 'asc' }, { date: 'desc' }],
            select: { athleteId: true, type: true, value: true, date: true },
          })
        : [],
      customIds.length
        ? this.prisma.customMetricValue.findMany({
            where: {
              athleteId: { in: athleteIds },
              customMetric: {
                customMetricId: { in: customIds },
                coachUserId,
              },
            },
            distinct: ['athleteId', 'customMetricId'],
            orderBy: [
              { athleteId: 'asc' },
              { customMetricId: 'asc' },
              { date: 'desc' },
            ],
            select: {
              athleteId: true,
              customMetricId: true,
              value: true,
              date: true,
            },
          })
        : [],
    ]);
    const latest: BulkLatestDto = {};
    const put = (athleteId: number, key: string, value: number, date: Date) => {
      latest[athleteId] = {
        ...latest[athleteId],
        [key]: { value, date: dayKey(date) },
      };
    };
    for (const row of metrics)
      put(row.athleteId, row.type, row.value, row.date);
    for (const row of custom) {
      put(row.athleteId, `custom:${row.customMetricId}`, row.value, row.date);
    }
    return latest;
  }

  /** TRIMP depends on resting and max heart rate: a change recomputes it */
  private heartRateChanged(cells: { athleteId: number; key: string }[]) {
    const athletes = new Set(
      cells
        .filter((cell) => cell.key === 'HR_REST' || cell.key === 'HR_MAX')
        .map((cell) => cell.athleteId),
    );
    for (const athleteId of athletes) {
      this.eventEmitter?.emit(
        HeartRateProfileChangedEvent.SLUG,
        new HeartRateProfileChangedEvent({ athleteId }),
      );
    }
  }

  /** POWER_TSS is scored against the FTP valid on each activity's date
   * (#256): a bulk FTP change — or its undo — recomputes it */
  private ftpChanged(cells: { athleteId: number; key: string }[]) {
    const athletes = new Set(
      cells
        .filter(
          (cell) => cell.key === 'FTP_CYCLING' || cell.key === 'FTP_RUNNING',
        )
        .map((cell) => cell.athleteId),
    );
    for (const athleteId of athletes) {
      this.eventEmitter?.emit(
        FtpChangedEvent.SLUG,
        new FtpChangedEvent({ athleteId }),
      );
    }
  }
}
