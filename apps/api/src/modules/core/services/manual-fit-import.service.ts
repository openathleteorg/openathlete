import { createHash } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Optional,
  PayloadTooLargeException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { Athlete, Prisma } from '@openathlete/database';
import {
  CompressedActivityStream,
  SPORT_TYPE,
  isValidGpsPoint,
} from '@openathlete/shared';

import { isRecentActivity } from 'src/common/constants/recent-activity.constant';

import { CoachActivityNoticeEvent } from '../../../events/coach-activity-notice.event';
import { AuthUser } from '../../auth/decorators/user.decorator';
import { PrismaService } from '../../prisma/services/prisma.service';
import { QueueService } from '../../queue/queue.service';
import { lockActivityImport } from '../helpers/activity-duplicates';
import { uncompressActivityStream } from '../helpers/activity-stream';
import {
  MAX_MANUAL_FIT_BYTES,
  prepareManualFit,
} from '../helpers/manual-fit-import';
import { prepareManualGpx } from '../helpers/manual-gpx-import';
import { prepareManualTcx } from '../helpers/manual-tcx-import';
import { FitParserStrategy } from '../helpers/strategies/fit-parser.strategy';
import { ActivityDuplicateService } from './activity-duplicate.service';

export type ManualFitFile = {
  originalname: string;
  size: number;
  buffer: Buffer;
};

type FileFormat = 'FIT' | 'GPX' | 'TCX';
type PreparedActivity =
  | ReturnType<typeof prepareManualFit>
  | ReturnType<typeof prepareManualGpx>
  | ReturnType<typeof prepareManualTcx>;

@Injectable()
export class ManualFitImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: QueueService,
    private readonly duplicates: ActivityDuplicateService,
    @Optional() private readonly emitter?: EventEmitter2,
  ) {}

  /** The activity always goes to the caller's own athlete profile. */
  private async ownAthlete(user: Pick<AuthUser, 'userId'>) {
    const athlete = await this.prisma.athlete.findUnique({
      where: { userId: user.userId },
    });
    if (!athlete) throw new ForbiddenException();
    return athlete;
  }

  private checkFile(
    file: ManualFitFile | undefined,
    format: FileFormat,
  ): asserts file is ManualFitFile {
    if (
      !file?.buffer?.length ||
      !file.originalname.toLowerCase().endsWith(`.${format.toLowerCase()}`)
    )
      throw new BadRequestException(`${format}_INVALID`);
    if (
      file.size > MAX_MANUAL_FIT_BYTES ||
      file.buffer.length > MAX_MANUAL_FIT_BYTES
    )
      throw new PayloadTooLargeException(`${format}_LIMIT`);
  }

  async import(
    user: Pick<AuthUser, 'userId'>,
    file: ManualFitFile | undefined,
    name: string,
    source: 'manual' | 'webhook' = 'manual',
  ) {
    const athlete = await this.ownAthlete(user);
    this.checkFile(file, 'FIT');
    let fit: ReturnType<typeof prepareManualFit>;
    try {
      fit = prepareManualFit(
        await new FitParserStrategy().parse(
          Uint8Array.from(file.buffer).buffer,
        ),
      );
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException('FIT_INVALID');
    }
    return this.save(athlete, fit, file, name, 'FIT', source);
  }

  /**
   * A recorded GPX activity. GPX has no reliable sport, so the athlete can
   * choose it; otherwise the track's type is used when known.
   */
  async importGpx(
    user: AuthUser,
    file: ManualFitFile | undefined,
    name: string,
    sport?: SPORT_TYPE,
  ) {
    const athlete = await this.ownAthlete(user);
    this.checkFile(file, 'GPX');
    return this.save(
      athlete,
      prepareManualGpx(file.buffer, sport),
      file,
      name,
      'GPX',
    );
  }

  /**
   * A recorded TCX activity. TCX only names running and biking, so the
   * athlete can choose the sport; otherwise the activity's own is used.
   */
  async importTcx(
    user: AuthUser,
    file: ManualFitFile | undefined,
    name: string,
    sport?: SPORT_TYPE,
  ) {
    const athlete = await this.ownAthlete(user);
    this.checkFile(file, 'TCX');
    let tcx: ReturnType<typeof prepareManualTcx>;
    try {
      tcx = prepareManualTcx(file.buffer, sport);
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException('TCX_INVALID');
    }
    return this.save(athlete, tcx, file, name, 'TCX');
  }

  /**
   * Stores a prepared file once: the same file again restores only missing
   * GPS, and another activity with the same start is refused. A new file of
   * the last days is processed like a synced activity; an older one, or the
   * same file again, as history.
   */
  private async save(
    athlete: Athlete,
    fit: PreparedActivity,
    file: ManualFitFile,
    name: string,
    format: FileFormat,
    source: 'manual' | 'webhook' = 'manual',
  ) {
    const externalId = `${format.toLowerCase()}-manual:${athlete.athleteId}:${createHash('sha256').update(file.buffer).digest('hex')}`;
    const findExisting = () =>
      this.prisma.eventActivity.findUnique({
        where: { externalId },
        include: { event: true },
      });
    const store = () =>
      this.prisma.$transaction(
        async (tx) => {
          // One import at a time per athlete, so two copies of a workout
          // cannot both pass the checks below. Other athletes are not held
          // up: a serializable transaction made their imports of the same
          // moment fail with conflicts.
          await lockActivityImport(tx, athlete.athleteId);
          const existing = await tx.eventActivity.findUnique({
            where: { externalId },
            include: { event: true },
          });
          if (existing) {
            // Restore only missing GPS from the exact same owned file. Keep
            // name, feedback, summaries, laps and processed sensor data intact.
            const stored = (existing.stream ?? {}) as CompressedActivityStream;
            const oldStream = uncompressActivityStream(stored);
            const newStream = uncompressActivityStream(fit.details.stream);
            if (
              !oldStream.latlng?.some(isValidGpsPoint) &&
              newStream.latlng?.some(isValidGpsPoint) &&
              oldStream.time?.length === newStream.time?.length &&
              oldStream.time?.every((t, i) => t === newStream.time?.[i])
            ) {
              await tx.eventActivity.update({
                where: { eventActivityId: existing.eventActivityId },
                data: {
                  stream: {
                    ...stored,
                    latlng: fit.details.stream.latlng,
                  } as Prisma.InputJsonObject,
                },
              });
            }
            return { activity: existing, alreadyImported: true };
          }
          const sameStart = await tx.event.findFirst({
            where: {
              athleteId: athlete.athleteId,
              type: 'ACTIVITY',
              startDate: fit.startDate,
            },
          });
          // The same workout synced from a provider, which started within
          // minutes of the file and lasted as long, is refused too
          const syncedCopy =
            sameStart ??
            (await this.duplicates.findDuplicate(
              athlete.athleteId,
              {
                source: 'FILE',
                startDate: fit.startDate,
                endDate: fit.endDate,
                movingTime: fit.activity.movingTime,
              },
              tx,
            ));
          if (syncedCopy)
            throw new ConflictException(`${format}_DUPLICATE_TIME`);
          const event = await tx.event.create({
            data: {
              athleteId: athlete.athleteId,
              type: 'ACTIVITY',
              name,
              startDate: fit.startDate,
              endDate: fit.endDate,
              activity: {
                create: {
                  ...fit.activity,
                  externalId,
                  pendingWebhookBulkImport:
                    source === 'webhook'
                      ? !isRecentActivity(fit.startDate)
                      : null,
                  provider: null,
                  stream: fit.details
                    .stream as unknown as Prisma.InputJsonObject,
                  segments: { create: fit.details.segments },
                },
              },
            },
            include: { activity: true },
          });
          return {
            activity: { ...event.activity!, event },
            alreadyImported: false,
          };
        },
        { timeout: 15000 },
      );
    let saved: Awaited<ReturnType<typeof store>>;
    try {
      saved = await store();
    } catch (error) {
      // The same file saved meanwhile, outside this lock
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== 'P2002'
      )
        throw error;
      const existing = await findExisting();
      if (!existing) throw new ConflictException(`${format}_CONFLICT`);
      saved = { activity: existing, alreadyImported: true };
    }
    // Apps send activities as they are recorded, as provider webhooks do: the
    // same age rule tells them from an archive uploaded at once
    const isNew =
      !saved.alreadyImported &&
      isRecentActivity(saved.activity.event.startDate);
    if (isNew)
      this.emitter?.emit(
        CoachActivityNoticeEvent.SLUG,
        new CoachActivityNoticeEvent({
          eventId: saved.activity.eventId,
          kind: 'ACTIVITY',
          deliveryKey: `import:${saved.activity.eventId}`,
        }),
      );
    let processingQueued = true;
    try {
      const { eventActivityId, eventId, pendingWebhookBulkImport } =
        saved.activity;
      if (pendingWebhookBulkImport != null) {
        // Concurrent deliveries can both observe the pending state. The stable
        // job ID also covers a crash between enqueue and clearing the flag.
        await this.queue.addActivityProcessingJob(
          eventActivityId,
          eventId,
          pendingWebhookBulkImport,
          `webhook-fit-${eventActivityId}`,
        );
        await this.prisma.eventActivity.update({
          where: { eventActivityId },
          data: { pendingWebhookBulkImport: null },
        });
      } else if (source === 'manual') {
        await this.queue.addActivityProcessingJob(
          eventActivityId,
          eventId,
          !isNew,
        );
      }
    } catch {
      processingQueued = false;
    }
    return {
      eventId: saved.activity.eventId,
      startDate: saved.activity.event.startDate,
      name: saved.activity.event.name,
      alreadyImported: saved.alreadyImported,
      processingQueued,
      warnings: fit.warnings,
    };
  }
}
