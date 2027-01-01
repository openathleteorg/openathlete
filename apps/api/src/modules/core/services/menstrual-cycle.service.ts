import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import {
  MenstrualDayLog,
  MenstrualDaySymptom,
  MenstrualFlow,
  MenstrualPeriod,
  Prisma,
} from '@openathlete/database';
import {
  CreateMenstrualPeriodDto,
  MENSTRUAL_FLOW,
  MENSTRUAL_MAX_PERIOD_DAYS,
  MENSTRUAL_OPEN_PERIOD_DAYS,
  MENSTRUAL_SYMPTOM,
  MENSTRUAL_TRACKING_OFF_ERROR,
  MenstrualCycleDto,
  MenstrualDayLogDto,
  MenstrualDaySymptomDto,
  MenstrualPeriodDto,
  MenstrualRangeDto,
  MenstrualSettingsDto,
  MenstrualShareDto,
  SaveMenstrualDayLogDto,
  UpdateMenstrualPeriodDto,
  UpdateMenstrualSettingsDto,
  menstrualPeriodLastDay,
  summarizeMenstrualCycle,
} from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { sharesMenstrualDataWith } from 'src/modules/auth/services/casl-ability.factory';
import { accessibleBy } from 'src/modules/auth/services/casl-prisma';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { activityDayStart } from '../helpers/training-load';

const toDate = (key: string): Date => new Date(`${key}T00:00:00Z`);
const toKey = (date: Date): string => date.toISOString().slice(0, 10);

const SYMPTOMS = new Set<string>(Object.values(MENSTRUAL_SYMPTOM));

/**
 * The athlete's menstrual tracking. Only the athlete writes, and only once
 * they turned it on; a coach reads what the athlete shared with them.
 *
 * Nothing here is logged or emitted as an event: no log line, analytics
 * event, push or email may carry this data.
 */
@Injectable()
export class MenstrualCycleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
  ) {}

  async getSettings(user: AuthUser): Promise<MenstrualSettingsDto> {
    const athleteId = this.ownAthleteId(user);
    const [settings, period, dayLog] = await Promise.all([
      this.prisma.menstrualSettings.findUnique({ where: { athleteId } }),
      this.prisma.menstrualPeriod.findFirst({
        where: { athleteId },
        select: { menstrualPeriodId: true },
      }),
      this.prisma.menstrualDayLog.findFirst({
        where: { athleteId },
        select: { menstrualDayLogId: true },
      }),
    ]);
    const hormonalContraception = settings?.hormonalContraception ?? null;

    return {
      enabled: !!settings?.enabledAt,
      hormonalContraception,
      aiEnabled: !!settings?.aiEnabledAt,
      alertsPaused: !!settings?.alertsPausedSince,
      hasData: !!period || !!dayLog || hormonalContraception !== null,
    };
  }

  /**
   * Turning the tracking off keeps the data and the shares, hidden: deleting
   * them is the athlete's separate choice (deleteAll).
   */
  async updateSettings(
    user: AuthUser,
    dto: UpdateMenstrualSettingsDto,
  ): Promise<MenstrualSettingsDto> {
    const athleteId = this.ownAthleteId(user);
    const current = await this.prisma.menstrualSettings.findUnique({
      where: { athleteId },
    });

    const { enabled, ...others } = dto;
    const changesOthers = Object.values(others).some(
      (value) => value !== undefined,
    );
    if (changesOthers && !(enabled ?? !!current?.enabledAt)) {
      throw trackingOff();
    }

    // A date says since when: turning on what is on already keeps it
    const since = (on: boolean | undefined, date?: Date | null) =>
      on === undefined ? undefined : on ? (date ?? new Date()) : null;
    const data = {
      enabledAt: since(enabled, current?.enabledAt),
      hormonalContraception: dto.hormonalContraception,
      aiEnabledAt: since(dto.aiEnabled, current?.aiEnabledAt),
      alertsPausedSince: since(dto.alertsPaused, current?.alertsPausedSince),
    };
    await this.prisma.menstrualSettings.upsert({
      where: { athleteId },
      create: { athleteId, ...data },
      update: data,
    });

    return this.getSettings(user);
  }

  /**
   * Every period, as the cycle day of any date depends on the one before it;
   * `range` only bounds the day logs.
   */
  async getCycle(
    user: AuthUser,
    range: MenstrualRangeDto,
    athleteId?: number,
  ): Promise<MenstrualCycleDto> {
    const target = await this.readableAthlete(user, athleteId);
    const ability = await this.abilities.getFor({ user });

    const [periods, dayLogs] = await Promise.all([
      this.prisma.menstrualPeriod.findMany({
        where: {
          AND: [
            accessibleBy(ability, 'read').MenstrualPeriod,
            { athleteId: target.athleteId },
          ],
        },
        orderBy: { startDate: 'asc' },
      }),
      this.prisma.menstrualDayLog.findMany({
        where: {
          AND: [
            accessibleBy(ability, 'read').MenstrualDayLog,
            {
              athleteId: target.athleteId,
              date: {
                gte: range.from ? toDate(range.from) : undefined,
                lte: range.to ? toDate(range.to) : undefined,
              },
            },
          ],
        },
        include: { symptoms: { orderBy: { symptom: 'asc' } } },
        orderBy: { date: 'asc' },
      }),
    ]);

    return {
      periods: periods.map(periodDto),
      dayLogs: dayLogs.map(dayLogDto),
      summary: summarizeMenstrualCycle(
        periods.map((period) => toKey(period.startDate)),
        toKey(activityDayStart(new Date(), target.timeZone)),
      ),
    };
  }

  async createPeriod(
    user: AuthUser,
    dto: CreateMenstrualPeriodDto,
  ): Promise<MenstrualPeriodDto> {
    const data = {
      startDate: toDate(dto.startDate),
      endDate: dto.endDate ? toDate(dto.endDate) : null,
    };
    return this.writing(user, async (tx, athleteId) => {
      await this.assertPeriodFits(tx, user, athleteId, data);
      return periodDto(
        await tx.menstrualPeriod.create({ data: { athleteId, ...data } }),
      );
    });
  }

  async updatePeriod(
    user: AuthUser,
    menstrualPeriodId: number,
    dto: UpdateMenstrualPeriodDto,
  ): Promise<MenstrualPeriodDto> {
    return this.writing(user, async (tx, athleteId) => {
      const period = await tx.menstrualPeriod.findFirst({
        where: { menstrualPeriodId, athleteId },
      });
      if (!period) throw new NotFoundException('Period not found');

      const data = {
        startDate: dto.startDate ? toDate(dto.startDate) : period.startDate,
        // Left out keeps the end, null clears it
        endDate:
          dto.endDate === undefined
            ? period.endDate
            : dto.endDate
              ? toDate(dto.endDate)
              : null,
      };
      await this.assertPeriodFits(tx, user, athleteId, data, menstrualPeriodId);
      return periodDto(
        await tx.menstrualPeriod.update({ where: { menstrualPeriodId }, data }),
      );
    });
  }

  async deletePeriod(user: AuthUser, menstrualPeriodId: number): Promise<void> {
    const athleteId = await this.trackingAthleteId(user);
    const { count } = await this.prisma.menstrualPeriod.deleteMany({
      where: { menstrualPeriodId, athleteId },
    });
    if (count === 0) throw new NotFoundException('Period not found');
  }

  /** One entry a day: saving again replaces it */
  async saveDayLog(
    user: AuthUser,
    dto: SaveMenstrualDayLogDto,
  ): Promise<MenstrualDayLogDto> {
    const date = toDate(dto.date);
    const flow = dto.flow as MenstrualFlow | null;
    return this.writing(user, async (tx, athleteId) => {
      await this.assertNotFuture(tx, user, date);
      const { menstrualDayLogId } = await tx.menstrualDayLog.upsert({
        where: { athleteId_date: { athleteId, date } },
        create: { athleteId, date, flow },
        update: { flow },
      });
      await tx.menstrualDaySymptom.deleteMany({ where: { menstrualDayLogId } });
      await tx.menstrualDaySymptom.createMany({
        data: dto.symptoms.map(({ symptom, severity }) => ({
          menstrualDayLogId,
          symptom,
          severity,
        })),
      });
      return dayLogDto(
        await tx.menstrualDayLog.findUniqueOrThrow({
          where: { menstrualDayLogId },
          include: { symptoms: { orderBy: { symptom: 'asc' } } },
        }),
      );
    });
  }

  async deleteDayLog(user: AuthUser, menstrualDayLogId: number): Promise<void> {
    const athleteId = await this.trackingAthleteId(user);
    const { count } = await this.prisma.menstrualDayLog.deleteMany({
      where: { menstrualDayLogId, athleteId },
    });
    if (count === 0) throw new NotFoundException('Entry not found');
  }

  /**
   * Erases everything, settings and shares included: the tracking is then
   * off, as if never used. Works while it is off too.
   */
  async deleteAll(user: AuthUser): Promise<void> {
    const where = { athleteId: this.ownAthleteId(user) };
    await this.prisma.$transaction([
      // First: it waits for what is being saved (writing), which the next
      // lines then delete, and refuses what comes after
      this.prisma.menstrualSettings.deleteMany({ where }),
      this.prisma.menstrualShare.deleteMany({ where }),
      this.prisma.menstrualDayLog.deleteMany({ where }),
      this.prisma.menstrualPeriod.deleteMany({ where }),
    ]);
  }

  /** The coaches the athlete shares with, listed while it is off too */
  async getShares(user: AuthUser): Promise<MenstrualShareDto[]> {
    const shares = await this.prisma.menstrualShare.findMany({
      where: { athleteId: this.ownAthleteId(user) },
      select: {
        coachUserId: true,
        grantedAt: true,
        coach: { select: { firstName: true, lastName: true } },
      },
      orderBy: { menstrualShareId: 'asc' },
    });
    return shares.map(({ coach, ...share }) => ({ ...share, ...coach }));
  }

  async share(
    user: AuthUser,
    coachUserId: number,
  ): Promise<MenstrualShareDto[]> {
    await this.writing(user, async (tx, athleteId) => {
      // Locks the link: if it is being ended at the same time, either this
      // sees it gone, or the clean-up that follows sees the new share
      const links = await tx.$queryRaw<unknown[]>`
        SELECT 1 FROM coach_athlete
        WHERE user_id = ${coachUserId} AND athlete_id = ${athleteId}
        FOR SHARE`;
      if (links.length === 0) {
        throw new NotFoundException('This user is not one of your coaches');
      }
      await tx.menstrualShare.upsert({
        where: { athleteId_coachUserId: { athleteId, coachUserId } },
        create: { athleteId, coachUserId },
        update: {},
      });
    });
    return this.getShares(user);
  }

  /** Works while the tracking is off, and when nothing was shared */
  async unshare(
    user: AuthUser,
    coachUserId: number,
  ): Promise<MenstrualShareDto[]> {
    await this.prisma.menstrualShare.deleteMany({
      where: { athleteId: this.ownAthleteId(user), coachUserId },
    });
    return this.getShares(user);
  }

  private ownAthleteId(user: AuthUser): number {
    if (!user.athlete) throw new NotFoundException('Athlete not found');
    return user.athlete.athleteId;
  }

  /** The user's own athlete, once they turned the tracking on */
  private async trackingAthleteId(user: AuthUser): Promise<number> {
    const athleteId = this.ownAthleteId(user);
    const settings = await this.prisma.menstrualSettings.findUnique({
      where: { athleteId },
      select: { enabledAt: true },
    });
    if (!settings?.enabledAt) throw trackingOff();
    return athleteId;
  }

  /**
   * Runs a write with the athlete's settings locked. Two requests at once
   * thus go one after the other: the second sees the period of the first when
   * it looks for an overlap, and nothing is saved behind deleteAll.
   */
  private async writing<T>(
    user: AuthUser,
    write: (tx: Prisma.TransactionClient, athleteId: number) => Promise<T>,
  ): Promise<T> {
    const athleteId = this.ownAthleteId(user);
    return this.prisma.$transaction(async (tx) => {
      const tracking = await tx.$queryRaw<unknown[]>`
        SELECT 1 FROM menstrual_settings
        WHERE athlete_id = ${athleteId} AND enabled_at IS NOT NULL
        FOR UPDATE`;
      if (tracking.length === 0) throw trackingOff();
      return write(tx, athleteId);
    });
  }

  /**
   * The athlete to read. A coach gets the same answer whether the athlete
   * does not share, turned the tracking off or never used it.
   */
  private async readableAthlete(
    user: AuthUser,
    athleteId?: number,
  ): Promise<{ athleteId: number; timeZone: string | null }> {
    const own =
      athleteId === undefined || athleteId === user.athlete?.athleteId;
    const id = own ? await this.trackingAthleteId(user) : athleteId;
    const athlete = await this.prisma.athlete.findFirst({
      where: {
        athleteId: id,
        ...(own ? {} : sharesMenstrualDataWith(user.userId)),
      },
      select: { athleteId: true, user: { select: { timeZone: true } } },
    });
    if (!athlete) {
      throw new ForbiddenException('This athlete does not share this with you');
    }
    return { athleteId: athlete.athleteId, timeZone: athlete.user.timeZone };
  }

  private async assertNotFuture(
    tx: Prisma.TransactionClient,
    user: AuthUser,
    date: Date,
  ): Promise<void> {
    const { timeZone } = await tx.user.findUniqueOrThrow({
      where: { userId: user.userId },
      select: { timeZone: true },
    });
    if (date > activityDayStart(new Date(), timeZone)) {
      throw new BadRequestException('This day has not come yet');
    }
  }

  private async assertPeriodFits(
    tx: Prisma.TransactionClient,
    user: AuthUser,
    athleteId: number,
    { startDate, endDate }: Pick<MenstrualPeriod, 'startDate' | 'endDate'>,
    exceptId?: number,
  ): Promise<void> {
    if (endDate && endDate < startDate) {
      throw new BadRequestException('A period cannot end before it starts');
    }
    if (
      endDate &&
      endDate.getTime() - startDate.getTime() >=
        MENSTRUAL_MAX_PERIOD_DAYS * 86_400_000
    ) {
      throw new BadRequestException('This period is too long');
    }
    await this.assertNotFuture(tx, user, endDate ?? startDate);

    // A period without an end counts for the days the calendar shows it on
    const lastDay = toDate(
      menstrualPeriodLastDay({
        startDate: toKey(startDate),
        endDate: endDate && toKey(endDate),
      }),
    );
    const openSince = new Date(
      startDate.getTime() - (MENSTRUAL_OPEN_PERIOD_DAYS - 1) * 86_400_000,
    );
    const overlapping = await tx.menstrualPeriod.findFirst({
      where: {
        athleteId,
        menstrualPeriodId: { not: exceptId },
        startDate: { lte: lastDay },
        OR: [
          { endDate: { gte: startDate } },
          { endDate: null, startDate: { gte: openSince } },
        ],
      },
      select: { menstrualPeriodId: true },
    });
    if (overlapping) throw periodOverlaps();
  }
}

const periodOverlaps = () =>
  new ConflictException('Another period covers these days');

const trackingOff = () =>
  new ForbiddenException({
    statusCode: 403,
    code: MENSTRUAL_TRACKING_OFF_ERROR,
    message: 'Turn the menstrual cycle tracking on first',
  });

const periodDto = (period: MenstrualPeriod): MenstrualPeriodDto => ({
  menstrualPeriodId: period.menstrualPeriodId,
  startDate: toKey(period.startDate),
  endDate: period.endDate && toKey(period.endDate),
  source: period.source,
});

const isListed = (
  row: Pick<MenstrualDaySymptom, 'symptom' | 'severity'>,
): row is MenstrualDaySymptomDto => SYMPTOMS.has(row.symptom);

const dayLogDto = (
  log: MenstrualDayLog & { symptoms: MenstrualDaySymptom[] },
): MenstrualDayLogDto => ({
  menstrualDayLogId: log.menstrualDayLogId,
  date: toKey(log.date),
  flow: log.flow as MENSTRUAL_FLOW | null,
  // A symptom since removed from the list is kept, but no longer shown
  symptoms: log.symptoms
    .map(({ symptom, severity }) => ({ symptom, severity }))
    .filter(isListed),
});
