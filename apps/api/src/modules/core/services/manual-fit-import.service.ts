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

import {
  type ActivityFileFormat,
  ConnectorProvider,
  Prisma,
} from '@openathlete/database';
import { SPORT_TYPE, isValidGpsPoint } from '@openathlete/shared';

import { isRecentActivity } from 'src/common/constants/recent-activity.constant';
import { ActivityFileService } from 'src/modules/stored-files/activity-file.service';

import { CoachActivityNoticeEvent } from '../../../events/coach-activity-notice.event';
import { AuthUser } from '../../auth/decorators/user.decorator';
import {
  type AthleteRow,
  PrismaService,
} from '../../prisma/services/prisma.service';
import { QueueService } from '../../queue/queue.service';
import {
  compressActivityStream,
  uncompressActivityStream,
} from '../helpers/activity-stream';
import {
  MAX_MANUAL_FIT_BYTES,
  MAX_MANUAL_FIT_RECORDS,
  prepareManualFit,
  splitFitSessions,
} from '../helpers/manual-fit-import';
import { prepareManualGpx } from '../helpers/manual-gpx-import';
import { prepareManualTcx } from '../helpers/manual-tcx-import';
import { readStream } from '../helpers/stored-stream';
import { FitParserStrategy } from '../helpers/strategies/fit-parser.strategy';
import { ActivityDuplicateService } from './activity-duplicate.service';

export type ManualFitFile = {
  originalname: string;
  size: number;
  buffer: Buffer;
};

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
    @Optional() private readonly files?: ActivityFileService,
  ) {}

  /** The activity always goes to the caller's own athlete profile. */
  private async ownAthlete(user: AuthUser) {
    const athlete = await this.prisma.athlete.findUnique({
      where: { userId: user.userId },
    });
    if (!athlete) throw new ForbiddenException();
    return athlete;
  }

  private checkFile(
    file: ManualFitFile | undefined,
    format: ActivityFileFormat,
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

  async import(user: AuthUser, file: ManualFitFile | undefined, name: string) {
    const athlete = await this.ownAthlete(user);
    this.checkFile(file, 'FIT');
    let fit: ReturnType<typeof prepareManualFit>;
    try {
      fit = prepareManualFit(
        await new FitParserStrategy(MAX_MANUAL_FIT_RECORDS).parse(
          Uint8Array.from(file.buffer).buffer,
        ),
      );
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException('FIT_INVALID');
    }
    return this.save(athlete, fit, file, name, 'FIT');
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
   * A workout the iOS app read from Apple Health, written as TCX on the
   * phone. Saved under HealthKit's id, so sending it again changes nothing,
   * and processed like an activity synced from a watch.
   */
  async importAppleHealth(
    user: AuthUser,
    file: ManualFitFile | undefined,
    name: string,
    sport: SPORT_TYPE,
    workoutId: string,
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
    return this.save(athlete, tcx, file, name, 'TCX', {
      source: {
        provider: 'APPLE_HEALTH',
        externalId: `apple-health:${athlete.athleteId}:${workoutId.toLowerCase()}`,
      },
    });
  }

  /**
   * A recorded file brought by an import from another platform, for an
   * athlete the caller may already write to. Handled as history: no coach
   * notice, processed with the bulk priority. A multisport FIT becomes one
   * activity per sport, as Garmin Connect splits it. Returns the activities
   * created, and how many the athlete already had, from this file or synced
   * from a watch. Throws a 400 with the format's code when the file is not
   * an activity.
   */
  async importRecorded(
    athleteId: number,
    file: {
      bytes: Buffer;
      format: ActivityFileFormat;
      /** Or made from the sport the file states, when the source has none */
      name: string | ((sport: SPORT_TYPE) => string);
      description?: string | null;
      sport?: SPORT_TYPE | null;
      /** Written by us from another format: not an original to keep */
      converted?: boolean;
    },
  ): Promise<{ eventIds: number[]; duplicates: number }> {
    const athlete = await this.prisma.athlete.findUniqueOrThrow({
      where: { athleteId },
    });
    const upload: ManualFitFile = {
      originalname: `activity.${file.format.toLowerCase()}`,
      size: file.bytes.length,
      buffer: file.bytes,
    };
    this.checkFile(upload, file.format);
    const parts = await this.prepare(file.bytes, file.format, file.sport);
    const result = { eventIds: [] as number[], duplicates: 0 };
    for (const [index, prepared] of parts.entries()) {
      try {
        const saved = await this.save(
          athlete,
          prepared,
          upload,
          typeof file.name === 'string'
            ? file.name
            : file.name(prepared.activity.sport as SPORT_TYPE),
          file.format,
          {
            description: file.description ?? '',
            history: true,
            converted: file.converted,
            ...(parts.length > 1 ? { part: index } : {}),
          },
        );
        if (saved.alreadyImported) result.duplicates++;
        else result.eventIds.push(saved.eventId);
      } catch (error) {
        if (!(error instanceof ConflictException)) throw error;
        result.duplicates++;
      }
    }
    return result;
  }

  /** A recorded file, read: one part per sport of a multisport file */
  private async prepare(
    bytes: Buffer,
    format: ActivityFileFormat,
    fileSport?: SPORT_TYPE | null,
  ): Promise<PreparedActivity[]> {
    const sport = fileSport ?? undefined;
    if (format === 'FIT') {
      let parsed: Awaited<ReturnType<FitParserStrategy['parse']>>;
      try {
        parsed = await new FitParserStrategy().parse(
          Uint8Array.from(bytes).buffer,
        );
      } catch (error) {
        if (error instanceof BadRequestException) throw error;
        throw new BadRequestException('FIT_INVALID');
      }
      return splitFitSessions(parsed).map(prepareManualFit);
    }
    if (format === 'GPX') return [prepareManualGpx(bytes, sport)];
    try {
      return [prepareManualTcx(bytes, sport)];
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException('TCX_INVALID');
    }
  }

  /**
   * Whether the athlete's calendar already holds this recording, synced from
   * a watch or Strava: what an import would skip, told before it runs. An
   * unreadable file is not, and the import says why.
   */
  async alreadyRecorded(
    athleteId: number,
    file: { bytes: Buffer; format: ActivityFileFormat },
  ): Promise<boolean> {
    let parts: PreparedActivity[];
    try {
      parts = await this.prepare(file.bytes, file.format);
    } catch {
      return false;
    }
    if (parts.length === 0) return false;
    for (const part of parts) {
      // The same two checks as the import: an activity starting at the same
      // second, or a synced copy of the same workout
      const sameStart = await this.prisma.event.findFirst({
        where: { athleteId, type: 'ACTIVITY', startDate: part.startDate },
        select: { eventId: true },
      });
      const copy =
        sameStart ??
        (await this.duplicates.findDuplicate(athleteId, {
          source: 'FILE',
          startDate: part.startDate,
          endDate: part.endDate,
          movingTime: part.activity.movingTime,
        }));
      if (!copy) return false;
    }
    return true;
  }

  /**
   * Stores a prepared file once: the same file again restores only missing
   * GPS, and another activity with the same start is refused. A new file of
   * the last days is processed like a synced activity; an older one, or the
   * same file again, as history.
   */
  private async save(
    athlete: AthleteRow,
    fit: PreparedActivity,
    file: ManualFitFile,
    name: string,
    format: ActivityFileFormat,
    options: {
      description?: string;
      history?: boolean;
      converted?: boolean;
      /** Which sport of a multisport file: each has an id of its own */
      part?: number;
      /** A connector's own id, instead of the file's hash */
      source?: { provider: ConnectorProvider; externalId: string };
    } = {},
  ) {
    const externalId =
      options.source?.externalId ??
      `${format.toLowerCase()}-manual:${athlete.athleteId}:${createHash('sha256').update(file.buffer).digest('hex')}${options.part === undefined ? '' : `:${options.part}`}`;
    const provider = options.source?.provider ?? null;
    const findExisting = () =>
      this.prisma.eventActivity.findUnique({
        where: { externalId },
        include: { event: true, storedStream: true },
      });
    const store = () =>
      this.prisma.$transaction(
        async (tx) => {
          // One import at a time per athlete, so two copies of a workout
          // cannot both pass the checks below. Other athletes are not held
          // up: a serializable transaction made their imports of the same
          // moment fail with conflicts.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(7139, ${athlete.athleteId}::int)`;
          const existing = await tx.eventActivity.findUnique({
            where: { externalId },
            include: { event: true, storedStream: true },
          });
          if (existing) {
            // Restore only missing GPS from the exact same owned file. Keep
            // name, feedback, summaries, laps and processed sensor data intact.
            const oldStream = (await readStream(existing)) ?? {};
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
                    ...compressActivityStream(oldStream),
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
                source: provider ?? 'FILE',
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
                  ...(options.description
                    ? { description: options.description }
                    : {}),
                  externalId,
                  provider,
                  stream: fit.details
                    .stream as unknown as Prisma.InputJsonObject,
                  segments: { create: fit.details.segments },
                },
              },
            },
            include: { activity: { include: { storedStream: true } } },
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
      !options.history &&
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
      // Reimporting an identical file can retry queue submission without duplicating data.
      await this.queue.addActivityProcessingJob(
        saved.activity.eventActivityId,
        saved.activity.eventId,
        !isNew,
      );
    } catch {
      processingQueued = false;
    }
    // A connector's file (Apple Health) is converted too, by our own app from
    // what the phone holds. The same file sent again is kept if it was not.
    if (!options.source && !options.converted) {
      await this.files?.keep(saved.activity.eventActivityId, {
        bytes: file.buffer,
        format,
        source: null,
      });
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
