import AdmZip from 'adm-zip';
import { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { GarminPersonalConnection, Prisma } from '@openathlete/database';
import {
  ApiEnvSchemaType,
  ConnectGarminPersonal,
  GarminPersonalIncidentReason,
  GarminPersonalIncidentStage,
  GarminPersonalIncidents,
  GarminPersonalPreferences,
  GarminPersonalResult,
  GarminPersonalStatus,
  GarminPersonalSync,
  GarminPersonalSyncResponse,
  MAX_ACTIVITY_FILE_BYTES,
  garminPersonalIncidentSchema,
  garminPersonalResultSchema,
  garminPersonalStatusSchema,
  isSportExcluded,
} from '@openathlete/shared';

import { peppersOf } from 'src/common/security/peppers';
import { createStream } from 'src/modules/core/helpers/stored-stream';
import { ActivityFileService } from 'src/modules/stored-files/activity-file.service';

import { CoachActivityNoticeEvent } from '../../../events/coach-activity-notice.event';
import { prepareManualFit } from '../../core/helpers/manual-fit-import';
import { FitParserStrategy } from '../../core/helpers/strategies/fit-parser.strategy';
import { PrismaService } from '../../prisma/services/prisma.service';
import { QueueService } from '../../queue/queue.service';
import { GarminPersonalCipher } from './garmin-personal-cipher';
import {
  GarminPersonalClient,
  GarminPersonalError,
  PersonalCredentials,
} from './garmin-personal-client';
import {
  PERSONAL_FIT_RULE_VERSION,
  PersonalActivityImportFailure,
  canRetryIncident,
  personalActivityIncident,
  personalActivityReceiptIncident,
} from './garmin-personal-import-incident';

export const PERSONAL_QUEUE = 'garmin-personal-sync';
export const PERSONAL_QUEUE_TTL_MS = 5 * 60000;
export const PERSONAL_ACTIVITY_RETRY_DELAY_MS = 60000;
export const MAX_ACTIVITY_RATE_LIMIT_RETRIES = 3;
export const MAX_ACTIVITY_QUEUE_AGE_MS = 6 * 60 * 60000;
const ACTIVITY_QUEUE_LOOKUP_TIMEOUT_MS = 5000;

export interface PersonalJob extends GarminPersonalSync {
  connectionId: number;
  version: number;
  /** The hourly sync: what it creates is new. Manual ranges are history */
  automatic?: boolean;
  /** Persist the order with the job: older jobs have an oldest-first checkpoint. */
  windowOrder?: 'newest-first';
  rateLimitRetries?: number;
  /** Retry only the incident owned by this connection, without searching the range. */
  retryIncidentId?: number;
}

interface PersonalAttempt {
  finalAttempt: boolean;
  retryDelayMs: number;
  /** Absolute deadline from the original BullMQ job timestamp. */
  retryDeadline: number;
}

export class PersonalActivityRetryExpired extends GarminPersonalError {}

export class PersonalActivityLeaseBusy extends Error {
  constructor(readonly retryAt: number) {
    super('Garmin Personal activity lease is held');
  }
}

const checkpointSchema = z.object({
  version: z.number().int(),
  startDate: z.string(),
  endDate: z.string(),
  nextWindow: z.number().int().nonnegative(),
  result: garminPersonalResultSchema,
});
const emptyResult = (): GarminPersonalResult => ({
  imported: 0,
  matched: 0,
  skipped: 0,
  filtered: 0,
  needsReview: 0,
  failed: 0,
  pending: 0,
  truncated: false,
});
const defaults = {
  activities: false,
  metrics: false,
  automatic: false,
  excludedSports: [],
};
/** Receipt of an activity the sport filter left out, until it changes */
const SPORT_EXCLUDED = 'SPORT_EXCLUDED';
const json = (value: unknown) => value as Prisma.InputJsonValue;

export function extractPersonalFit(zipBytes: Buffer): Buffer {
  try {
    const entries = new AdmZip(zipBytes)
      .getEntries()
      .filter((v) => !v.isDirectory);
    const fits = entries.filter((v) => /\.fit$/i.test(v.entryName));
    if (
      entries.length > 16 ||
      fits.length !== 1 ||
      fits[0].header.size > MAX_ACTIVITY_FILE_BYTES
    )
      throw new Error();
    // No filesystem extraction, no trusting archive paths, bounded uncompressed FIT size.
    const fit = fits[0].getData();
    if (!fit.length || fit.length > MAX_ACTIVITY_FILE_BYTES) throw new Error();
    return fit;
  } catch {
    throw new GarminPersonalError('invalid_response');
  }
}

/** Garmin's activity search is proven for windows of at most 28 calendar
 * days. Manual history starts at the requested end date. An older job's
 * checkpoint counts windows from the start, so it must keep that order.
 * Windows are contiguous (no overlap), assuming Garmin's date filter is
 * inclusive of both bounds on the activity start date; the per-activity
 * (connectionId, externalId) dedup absorbs any boundary duplicate. On a long
 * backfill a transient Garmin 429 fails the run, but BullMQ retries it and
 * completed windows are checkpointed and activity receipts deduplicate
 * work in the interrupted window. */
export const PERSONAL_SYNC_WINDOW_DAYS = 28;
export function syncWindows(
  startDate: string,
  endDate: string,
  order: 'newest-first' | 'oldest-first' = 'oldest-first',
): Array<{ startDate: string; endDate: string }> {
  const windows: Array<{ startDate: string; endDate: string }> = [];
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  const day = 86400000;
  const span = (PERSONAL_SYNC_WINDOW_DAYS - 1) * day;
  for (
    let offset = 0;
    offset <= end - start;
    offset += PERSONAL_SYNC_WINDOW_DAYS * day
  ) {
    const windowStart =
      order === 'newest-first'
        ? Math.max(start, end - offset - span)
        : start + offset;
    const windowEnd =
      order === 'newest-first'
        ? end - offset
        : Math.min(end, start + offset + span);
    windows.push({
      startDate: new Date(windowStart).toISOString().slice(0, 10),
      endDate: new Date(windowEnd).toISOString().slice(0, 10),
    });
  }
  return windows;
}

@Injectable()
export class GarminPersonalService {
  private readonly logger = new Logger(GarminPersonalService.name);
  private readonly cipher: GarminPersonalCipher;
  constructor(
    private readonly prisma: PrismaService,
    private readonly client: GarminPersonalClient,
    private readonly config: ConfigService<ApiEnvSchemaType, true>,
    @Optional()
    @InjectQueue(PERSONAL_QUEUE)
    private readonly jobs: Queue<PersonalJob> | undefined,
    @Inject(forwardRef(() => QueueService))
    private readonly processing: QueueService,
    @Optional() private readonly emitter?: EventEmitter2,
    @Optional() private readonly files?: ActivityFileService,
  ) {
    this.cipher = new GarminPersonalCipher(peppersOf(config));
  }

  private async athlete(userId: number) {
    const athlete = await this.prisma.athlete.findUnique({
      where: { userId },
      select: { athleteId: true },
    });
    if (!athlete) throw new ForbiddenException();
    return athlete.athleteId;
  }
  private activeUntil(c: GarminPersonalConnection | null): Date | null {
    if (!c) return null;
    if (c.leaseUntil && c.leaseUntil.getTime() > Date.now())
      return c.leaseUntil;
    if (c.status === 'queued') {
      const deadline = new Date(
        (c.queuedAt ?? c.updatedAt).getTime() + PERSONAL_QUEUE_TTL_MS,
      );
      if (deadline.getTime() > Date.now()) return deadline;
    }
    return null;
  }
  private importInProgress(c: GarminPersonalConnection | null): boolean {
    return (
      !!c && (!!this.activeUntil(c) || ['queued', 'running'].includes(c.status))
    );
  }

  // A failed or slow Redis lookup is different from a missing job. Keep the
  // checkpoint and version until the job state can be verified.
  private async queueRecoveryDeadline(
    c: GarminPersonalConnection,
  ): Promise<number> {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const lookup = async () => {
        const job = await this.jobs?.getJob(`personal-${c.id}-${c.version}`);
        if (!job) return 0;
        const deadline = job.timestamp + MAX_ACTIVITY_QUEUE_AGE_MS;
        if (deadline <= Date.now()) return 0;
        const state = await job.getState();
        return ['waiting', 'delayed', 'active'].includes(state) ? deadline : 0;
      };
      return await Promise.race([
        lookup(),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error('Garmin Personal queue lookup timed out')),
            ACTIVITY_QUEUE_LOOKUP_TIMEOUT_MS,
          );
        }),
      ]);
    } finally {
      clearTimeout(timeout);
    }
  }

  private async recoverStale(
    tx: Prisma.TransactionClient,
    c: GarminPersonalConnection,
    deadline: number,
  ) {
    const now = Date.now();
    const recoverable = deadline > now;
    // Match the whole lease snapshot: a heartbeat/claim racing this write wins
    // rather than being erased. Bumping version invalidates abandoned jobs.
    await tx.garminPersonalConnection.updateMany({
      where: {
        id: c.id,
        version: c.version,
        status: c.status,
        leaseId: c.leaseId,
        leaseUntil: c.leaseUntil,
        queuedAt: c.queuedAt,
        updatedAt: c.updatedAt,
      },
      data: {
        status: recoverable ? 'queued' : 'failed',
        error: recoverable ? c.error : 'unavailable',
        ...(recoverable ? {} : { version: { increment: 1 } }),
        leaseId: null,
        leaseUntil: null,
        queuedAt: recoverable
          ? new Date(Math.min(now, deadline - PERSONAL_QUEUE_TTL_MS))
          : null,
      },
    });
    return tx.garminPersonalConnection.findUnique({
      where: { athleteId: c.athleteId },
    });
  }
  private async readConnection(athleteId: number) {
    const observed = await this.prisma.garminPersonalConnection.findUnique({
      where: { athleteId },
    });
    // Normal status polling must not wait on a large activity write's lock.
    if (
      !observed ||
      !['queued', 'running'].includes(observed.status) ||
      this.activeUntil(observed)
    )
      return observed;
    let deadline: number;
    try {
      // Redis I/O is outside the transaction. The exact observed snapshot
      // is used for the conditional recovery after obtaining the lock.
      deadline = await this.queueRecoveryDeadline(observed);
    } catch {
      return this.prisma.garminPersonalConnection.findUnique({
        where: { athleteId },
      });
    }
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, athleteId);
      return this.recoverStale(tx, observed, deadline);
    });
  }
  private statusOf(c: GarminPersonalConnection | null): GarminPersonalStatus {
    return garminPersonalStatusSchema.parse({
      connected: !!c?.encryptedCredentials,
      activeUntil: this.activeUntil(c)?.toISOString() ?? null,
      preferences: c
        ? {
            activities: c.activities,
            metrics: c.metrics,
            automatic: c.automatic,
            excludedSports: c.excludedSports,
          }
        : defaults,
      status: c?.status ?? 'disconnected',
      error: c?.error ?? null,
      lastSyncedAt: c?.lastSyncedAt?.toISOString() ?? null,
      result: c?.result ?? null,
    });
  }
  async status(userId: number) {
    return this.statusOf(await this.readConnection(await this.athlete(userId)));
  }
  async connect(userId: number, dto: ConnectGarminPersonal) {
    const athleteId = await this.athlete(userId);
    let credentials: PersonalCredentials;
    try {
      credentials = await this.client.authorize(dto.apiKey);
      // Validate data access as well as the token; never accept an arbitrary pasted bearer token.
      const profile = await this.client.get(
        credentials,
        '/userprofile-service/userprofile/settings',
      );
      if (!profile || typeof profile !== 'object' || Array.isArray(profile))
        throw new GarminPersonalError('invalid_response');
    } catch (error) {
      throw new BadRequestException(
        error instanceof GarminPersonalError ? error.code : 'unavailable',
      );
    }
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, athleteId);
      const values = {
        encryptedCredentials: this.cipher.encrypt(
          athleteId,
          JSON.stringify(credentials),
        ),
        activities: dto.activities,
        ...(dto.metrics !== undefined ? { metrics: dto.metrics } : {}),
        automatic: dto.automatic,
        ...(dto.excludedSports !== undefined
          ? { excludedSports: dto.excludedSports }
          : {}),
        status: 'idle',
        error: null,
        result: Prisma.DbNull,
        activityCheckpoint: Prisma.DbNull,
        leaseId: null,
        leaseUntil: null,
        queuedAt: null,
      };
      const c = await tx.garminPersonalConnection.upsert({
        where: { athleteId },
        create: { athleteId, ...values },
        update: { ...values, version: { increment: 1 } },
      });
      await tx.garminPersonalMetricDay.updateMany({
        where: { connectionId: c.id, status: { in: ['queued', 'running'] } },
        data: {
          status: 'failed',
          error: 'cancelled',
          leaseId: null,
          leaseUntil: null,
        },
      });
      return this.statusOf(c);
    });
  }
  async preferences(userId: number, preferences: GarminPersonalPreferences) {
    const athleteId = await this.athlete(userId);
    if (this.importInProgress(await this.readConnection(athleteId)))
      throw new ConflictException('sync_in_progress');
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, athleteId);
      const c = await tx.garminPersonalConnection.findUnique({
        where: { athleteId },
      });
      if (!c?.encryptedCredentials || c.status === 'key_required')
        throw new BadRequestException('key_required');
      if (this.importInProgress(c))
        throw new ConflictException('sync_in_progress');
      // The conditional write also covers a worker acquiring its lease after
      // this transaction read the connection. Do not invalidate an active job.
      const changed = await tx.garminPersonalConnection.updateMany({
        where: {
          id: c.id,
          version: c.version,
          status: c.status,
          queuedAt: c.queuedAt,
          updatedAt: c.updatedAt,
          OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }],
        },
        data: {
          ...preferences,
          version: { increment: 1 },
          activityCheckpoint: Prisma.DbNull,
          leaseId: null,
          leaseUntil: null,
          queuedAt: null,
          status: 'idle',
          error: null,
        },
      });
      if (!changed.count) throw new ConflictException('sync_in_progress');
      // Activities the old filter left out are looked at again by the next
      // sync, which imports those the new filter lets through
      const excluded = preferences.excludedSports;
      if (
        excluded !== undefined &&
        (excluded.length !== c.excludedSports.length ||
          excluded.some((sport) => !c.excludedSports.includes(sport)))
      )
        await tx.garminPersonalItem.deleteMany({
          where: { connectionId: c.id, skipReason: SPORT_EXCLUDED },
        });
      if (preferences.metrics === false)
        await tx.garminPersonalMetricDay.updateMany({
          where: { connectionId: c.id, status: { in: ['queued', 'running'] } },
          data: {
            status: 'failed',
            error: 'cancelled',
            leaseId: null,
            leaseUntil: null,
          },
        });
    });
    return this.status(userId);
  }
  async disconnect(userId: number) {
    const athleteId = await this.athlete(userId);
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, athleteId);
      await tx.garminPersonalMetricDay.updateMany({
        where: {
          connection: { athleteId },
          status: { in: ['queued', 'running'] },
        },
        data: {
          status: 'failed',
          error: 'cancelled',
          leaseId: null,
          leaseUntil: null,
        },
      });
      await tx.garminPersonalConnection.updateMany({
        where: { athleteId },
        data: {
          encryptedCredentials: null,
          ...defaults,
          status: 'disconnected',
          version: { increment: 1 },
          activityCheckpoint: Prisma.DbNull,
          leaseId: null,
          leaseUntil: null,
          queuedAt: null,
          error: null,
        },
      });
    });
    return this.status(userId);
  }
  async enqueue(
    userId: number,
    range: GarminPersonalSync,
    automatic = false,
  ): Promise<GarminPersonalSyncResponse> {
    return this.queueActivity(userId, { range, automatic });
  }

  async retryIncident(userId: number, incidentId: number) {
    if (incidentId < 1 || incidentId > 2147483647)
      throw new BadRequestException('invalid_incident');
    return this.queueActivity(userId, { incidentId });
  }

  private async queueActivity(
    userId: number,
    request:
      | { range: GarminPersonalSync; automatic: boolean }
      | { incidentId: number },
  ): Promise<GarminPersonalSyncResponse> {
    if (!this.jobs) throw new BadRequestException('PROVIDER_NOT_CONFIGURED');
    const athleteId = await this.athlete(userId);
    await this.readConnection(athleteId);
    const queued = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, athleteId);
      const c = await tx.garminPersonalConnection.findUnique({
        where: { athleteId },
      });
      if (!c?.encryptedCredentials || c.status === 'key_required')
        throw new BadRequestException('key_required');
      if (!c.activities) throw new BadRequestException('imports_disabled');
      let work: GarminPersonalSync & { retryIncidentId?: number };
      if ('incidentId' in request) {
        const incident = await tx.garminPersonalImportIncident.findFirst({
          where: { id: request.incidentId, connectionId: c.id },
        });
        if (!incident) throw new NotFoundException();
        if (!canRetryIncident(incident))
          throw new BadRequestException('incident_not_retryable');
        work = {
          startDate: incident.windowStart.toISOString().slice(0, 10),
          endDate: incident.windowEnd.toISOString().slice(0, 10),
          retryIncidentId: incident.id,
        };
      } else {
        work = request.range;
      }
      if (this.importInProgress(c)) return null;
      const updated = await tx.garminPersonalConnection.update({
        where: { id: c.id },
        data: {
          version: { increment: 1 },
          status: 'queued',
          activityCheckpoint: Prisma.DbNull,
          queuedAt: new Date(),
          leaseId: null,
          leaseUntil: null,
          error: null,
        },
      });
      return { c: updated, range: work };
    });
    if (!queued) return { queued: false };
    const { c, range } = queued;
    const automatic = 'range' in request && request.automatic;
    const jobId = `personal-${c.id}-${c.version}`;
    try {
      await this.jobs.add(
        'pull',
        {
          connectionId: c.id,
          version: c.version,
          ...range,
          automatic,
          ...(automatic ? {} : { windowOrder: 'newest-first' }),
        },
        {
          jobId,
          attempts: 3,
          backoff: {
            type: 'exponential',
            delay: PERSONAL_ACTIVITY_RETRY_DELAY_MS,
          },
          removeOnComplete: { age: 86400, count: 1000 },
          removeOnFail: { age: 604800, count: 1000 },
        },
      );
    } catch {
      await this.prisma.garminPersonalConnection.updateMany({
        where: { id: c.id, version: c.version, status: 'queued' },
        data: { status: 'failed', queuedAt: null, error: 'unavailable' },
      });
      throw new BadRequestException('unavailable');
    }
    return { queued: true };
  }
  private lock(tx: Prisma.TransactionClient, athleteId: number) {
    return tx.$executeRaw`SELECT pg_advisory_xact_lock(72468, ${athleteId}::integer)`;
  }
  private async current(
    tx: Prisma.TransactionClient,
    c: GarminPersonalConnection,
    kind: 'activities',
  ) {
    await this.lock(tx, c.athleteId);
    const current = await tx.garminPersonalConnection.findUnique({
      where: { id: c.id },
    });
    if (
      !current?.encryptedCredentials ||
      current.version !== c.version ||
      current.leaseId !== c.leaseId ||
      !current[kind]
    )
      throw new GarminPersonalError('key_required');
  }
  async incidents(
    userId: number,
    page: number,
  ): Promise<GarminPersonalIncidents> {
    const athleteId = await this.athlete(userId);
    const where = { connection: { athleteId } };
    const pageSize = 25;
    const [rows, total] = await Promise.all([
      this.prisma.garminPersonalImportIncident.findMany({
        where,
        orderBy: [{ lastSeenAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.garminPersonalImportIncident.count({ where }),
    ]);
    const incidents = rows.flatMap((row) => {
      const parsed = garminPersonalIncidentSchema.safeParse({
        ...row,
        retryable: canRetryIncident(row),
        windowStart: row.windowStart.toISOString().slice(0, 10),
        windowEnd: row.windowEnd.toISOString().slice(0, 10),
        firstSeenAt: row.firstSeenAt.toISOString(),
        lastSeenAt: row.lastSeenAt.toISOString(),
        quarantined:
          row.resolvedAt === null &&
          row.quarantineVersion === PERSONAL_FIT_RULE_VERSION,
        resolvedAt: row.resolvedAt?.toISOString() ?? null,
      });
      return parsed.success ? [parsed.data] : [];
    });
    return { incidents, total, pageSize };
  }

  /** The history of failed imports never stops an import that goes well */
  private async bestEffort(write: () => Promise<unknown>) {
    try {
      await write();
    } catch (error) {
      // The key was removed meanwhile: the import itself stops there
      if (error instanceof GarminPersonalError) throw error;
      this.logger.warn(
        `Garmin import incident not saved: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async quarantinedActivities(
    connectionId: number,
    externalIds: string[],
  ) {
    const blocked = new Set<string>();
    if (!externalIds.length) return blocked;
    // One lookup per page. If diagnostics are unavailable, let imports proceed.
    await this.bestEffort(async () => {
      const incidents = await this.prisma.garminPersonalImportIncident.findMany(
        {
          where: {
            connectionId,
            externalId: { in: externalIds },
            resolvedAt: null,
            quarantineVersion: PERSONAL_FIT_RULE_VERSION,
          },
          select: { externalId: true },
        },
      );
      for (const incident of incidents) blocked.add(incident.externalId);
    });
    return blocked;
  }

  private async recordIncident(
    c: GarminPersonalConnection,
    activity: { activityId: string; activityName?: string },
    window: { startDate: string; endDate: string },
    incident: {
      stage: GarminPersonalIncidentStage;
      reason: GarminPersonalIncidentReason;
      quarantineVersion?: number;
    },
    occurrence: boolean,
  ) {
    await this.bestEffort(() =>
      this.prisma.$transaction(async (tx) => {
        await this.current(tx, c, 'activities');
        const where = {
          connectionId_externalId: {
            connectionId: c.id,
            externalId: activity.activityId,
          },
        };
        const data = {
          name: (activity.activityName ?? 'Garmin').slice(0, 500),
          windowStart: new Date(`${window.startDate}T00:00:00Z`),
          windowEnd: new Date(`${window.endDate}T00:00:00Z`),
          ...incident,
          quarantineVersion: incident.quarantineVersion ?? null,
          lastSeenAt: new Date(),
          resolvedAt: null,
        };
        await tx.garminPersonalImportIncident.upsert({
          where,
          create: {
            connectionId: c.id,
            externalId: activity.activityId,
            ...data,
          },
          update: {
            ...data,
            ...(occurrence ? { occurrences: { increment: 1 } } : {}),
          },
        });
      }),
    );
  }

  private async resolveIncident(
    c: GarminPersonalConnection,
    externalId: string,
  ) {
    await this.bestEffort(async () => {
      const where = { connectionId: c.id, externalId, resolvedAt: null };
      // Most imported activities have never had an incident; avoid a write
      // transaction for every successful activity in a large backfill.
      if (
        !(await this.prisma.garminPersonalImportIncident.findFirst({
          where,
          select: { id: true },
        }))
      )
        return;
      await this.prisma.$transaction(async (tx) => {
        await this.current(tx, c, 'activities');
        await tx.garminPersonalImportIncident.updateMany({
          where,
          data: { resolvedAt: new Date() },
        });
      });
    });
  }

  private async retryActivities(connectionId: number, id: number) {
    // A queued incident may have been resolved or become ineligible.
    const incident = await this.prisma.garminPersonalImportIncident.findFirst({
      where: { id, connectionId },
    });
    if (!incident || !canRetryIncident(incident)) return [];
    return [{ activityId: incident.externalId, activityName: incident.name }];
  }

  private async storeActivity(
    c: GarminPersonalConnection,
    externalId: string,
    name: string,
    fit: ReturnType<typeof prepareManualFit>,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        await this.current(tx, c, 'activities');
        const identity = { connectionId: c.id, externalId };
        const existing = await tx.garminPersonalItem.findUnique({
          where: { connectionId_externalId: identity },
        });
        if (existing) return { item: existing, created: false };
        const original = await tx.eventActivity.findFirst({
          where: {
            provider: 'GARMIN',
            externalId,
            event: { athleteId: c.athleteId },
          },
        });
        const near = original
          ? []
          : await tx.event.findMany({
              where: {
                athleteId: c.athleteId,
                type: 'ACTIVITY',
                startDate: {
                  gte: new Date(fit.startDate.getTime() - 30000),
                  lte: new Date(fit.startDate.getTime() + 30000),
                },
              },
              include: { activity: true },
            });
        // Only a unique close recording with comparable sport, time and distance can match.
        // An edited or ambiguous candidate is left untouched and uncounted for review.
        const matches = near.filter(
          (v) =>
            v.activity?.sport === fit.activity.sport &&
            Math.abs(
              v.endDate.getTime() -
                v.startDate.getTime() -
                (fit.endDate.getTime() - fit.startDate.getTime()),
            ) <= 30000 &&
            fit.activity.distance > 0 &&
            Math.abs(v.activity.distance - fit.activity.distance) <=
              Math.max(50, fit.activity.distance * 0.01),
        );
        let activity =
          original ??
          (near.length === 1 && matches.length === 1
            ? matches[0].activity
            : null);
        const needsReview = !activity && near.length > 0;
        let created = false;
        if (!activity && !needsReview) {
          const event = await tx.event.create({
            data: {
              athleteId: c.athleteId,
              type: 'ACTIVITY',
              name,
              startDate: fit.startDate,
              endDate: fit.endDate,
              activity: {
                create: {
                  ...fit.activity,
                  provider: 'GARMIN',
                  externalId: `garmin-personal:${c.athleteId}:${externalId}`,
                  ...(await createStream(fit.details.stream)),
                  segments: { create: fit.details.segments },
                },
              },
            },
            include: { activity: true },
          });
          activity = event.activity;
          created = true;
        }
        const item = await tx.garminPersonalItem.create({
          data: {
            ...identity,
            eventActivityId: activity?.eventActivityId,
            processingPending: created,
            needsReview,
          },
        });
        return { item, created };
      },
      { timeout: 15000 },
    );
  }

  private async storeSkippedActivity(
    c: GarminPersonalConnection,
    externalId: string,
    reason: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.current(tx, c, 'activities');
      // Preserve existing matches, local-deletion tombstones and review receipts.
      return tx.garminPersonalItem.upsert({
        where: { connectionId_externalId: { connectionId: c.id, externalId } },
        create: { connectionId: c.id, externalId, skipReason: reason },
        update: {},
      });
    });
  }

  private async importDownloadedActivity(
    c: GarminPersonalConnection,
    externalId: string,
    name: string,
    download: () => Promise<Buffer>,
  ) {
    let archive: Buffer;
    try {
      archive = await download();
    } catch (error) {
      throw new PersonalActivityImportFailure('download', error);
    }
    let bytes: Buffer;
    let fit: ReturnType<typeof prepareManualFit>;
    let validationRejected = false;
    try {
      bytes = extractPersonalFit(archive);
      const parsed = await new FitParserStrategy().parse(
        Uint8Array.from(bytes).buffer,
      );
      const session = parsed.fit?.sessions[0];
      const start = session?.startTime;
      const seconds = Math.max(
        Number(session?.totalElapsedTime) || 0,
        Number(session?.totalTimerTime) || 0,
        parsed.stream.time?.at(-1) ?? 0,
      );
      // The validator also rejects sessions ending in the future. Let those
      // become eligible as time passes, even without a parser update.
      validationRejected =
        !!parsed.fit &&
        !parsed.fit.decodeErrors &&
        (!(start instanceof Date) ||
          seconds > 7 * 86400 ||
          start.getTime() + seconds * 1000 <= Date.now());
      fit = prepareManualFit(parsed);
    } catch (error) {
      // Only explicit policy rejections are permanent. Corrupt/truncated files,
      // failed downloads, parse errors and database errors remain retryable.
      if (
        error instanceof BadRequestException &&
        [
          'FIT_MULTISPORT_UNSUPPORTED',
          'FIT_NOT_ACTIVITY',
          'FIT_LIMIT',
        ].includes(error.message)
      ) {
        return {
          item: await this.storeSkippedActivity(c, externalId, error.message),
          created: false,
        };
      }
      throw new PersonalActivityImportFailure(
        'parse',
        error,
        validationRejected,
      );
    }
    // The sport is known once the file is read. The receipt keeps the next
    // syncs from downloading it again while the filter stays the same
    if (isSportExcluded(c.excludedSports, fit.activity.sport))
      return {
        item: await this.storeSkippedActivity(c, externalId, SPORT_EXCLUDED),
        created: false,
      };
    const stored = await this.storeActivity(c, externalId, name, fit);
    if (stored.created && stored.item.eventActivityId) {
      await this.files?.keep(stored.item.eventActivityId, {
        bytes,
        format: 'FIT',
        source: 'GARMIN',
      });
    }
    return stored;
  }
  async expireActivityRetry(
    job: PersonalJob,
    code: GarminPersonalError['code'],
  ) {
    // A redelivered job must not invalidate a newer import or a live worker.
    await this.prisma.garminPersonalConnection.updateMany({
      where: {
        id: job.connectionId,
        version: job.version,
        status: { in: ['queued', 'running'] },
        OR: [{ leaseUntil: null }, { leaseUntil: { lte: new Date() } }],
      },
      data: {
        status: 'failed',
        error: code,
        queuedAt: null,
        leaseId: null,
        leaseUntil: null,
        version: { increment: 1 },
      },
    });
  }

  async run(job: PersonalJob, attempt: PersonalAttempt) {
    if (this.config.get('GARMIN_PERSONAL_API_ENABLED') !== true) return;
    const stored = await this.prisma.garminPersonalConnection.findUnique({
      where: { id: job.connectionId },
    });
    const c = stored ? await this.readConnection(stored.athleteId) : null;
    if (!c?.encryptedCredentials || c.version !== job.version || !c.activities)
      return;
    if (c.status === 'key_required')
      throw new GarminPersonalError('key_required');
    if (['completed', 'partial'].includes(c.status)) {
      const result = garminPersonalResultSchema.safeParse(c.result);
      return result.success ? result.data : undefined;
    }
    if (Date.now() >= attempt.retryDeadline) {
      const code = c.error === 'rate_limited' ? 'rate_limited' : 'unavailable';
      await this.expireActivityRetry(job, code);
      throw new PersonalActivityRetryExpired(code);
    }
    if (
      c.status === 'queued' &&
      c.queuedAt &&
      c.queuedAt.getTime() > Date.now()
    ) {
      throw new PersonalActivityLeaseBusy(c.queuedAt.getTime());
    }
    const leaseId = randomUUID();
    const claim = await this.prisma.garminPersonalConnection.updateMany({
      where: {
        id: c.id,
        version: c.version,
        updatedAt: c.updatedAt,
        OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }],
      },
      data: {
        leaseId,
        leaseUntil: new Date(Date.now() + 1200000),
        status: 'running',
        queuedAt: null,
        error: null,
      },
    });
    if (!claim.count) {
      const current = await this.prisma.garminPersonalConnection.findUnique({
        where: { id: c.id },
      });
      if (
        current?.version === c.version &&
        current.activities &&
        current.encryptedCredentials &&
        !['completed', 'partial', 'key_required', 'disconnected'].includes(
          current.status,
        )
      ) {
        // A competing heartbeat or wellness credential refresh changed the
        // row between the read and claim. Let BullMQ deliver it again.
        const retryAt = Math.max(
          Date.now() + 1000,
          current.leaseUntil?.getTime() ?? 0,
          current.queuedAt?.getTime() ?? 0,
        );
        throw new PersonalActivityLeaseBusy(retryAt);
      }
      return;
    }
    const owned = { ...c, leaseId };
    const windows = syncWindows(job.startDate, job.endDate, job.windowOrder);
    const saved = checkpointSchema.safeParse(c.activityCheckpoint);
    const checkpoint =
      saved.success &&
      saved.data.version === job.version &&
      saved.data.startDate === job.startDate &&
      saved.data.endDate === job.endDate &&
      saved.data.nextWindow <= windows.length
        ? saved.data
        : null;
    const result = checkpoint ? { ...checkpoint.result } : emptyResult();
    try {
      let credentials: PersonalCredentials;
      try {
        credentials = JSON.parse(
          this.cipher.decrypt(c.athleteId, c.encryptedCredentials),
        ) as PersonalCredentials;
        if (
          !credentials?.apiKey ||
          !credentials.token ||
          !Number.isFinite(credentials.expiresAt)
        )
          throw new Error();
      } catch {
        // A restored database with a different pepper or corrupt ciphertext
        // cannot recover without a new key. Never keep retrying it hourly.
        throw new GarminPersonalError('key_required');
      }
      const persist = async () => {
        const updated = await this.prisma.garminPersonalConnection.updateMany({
          where: { id: c.id, version: c.version, leaseId },
          data: {
            encryptedCredentials: this.cipher.encrypt(
              c.athleteId,
              JSON.stringify(credentials),
            ),
            leaseUntil: new Date(Date.now() + 1200000),
          },
        });
        if (!updated.count) throw new GarminPersonalError('key_required');
      };
      const request = async <T>(get: () => Promise<T>): Promise<T> => {
        if (credentials.expiresAt <= Date.now() + 3600000) {
          credentials = await this.client.authorize(credentials.apiKey);
          await persist();
        }
        try {
          return await get();
        } catch (error) {
          if (
            !(error instanceof GarminPersonalError) ||
            error.code !== 'key_required'
          )
            throw error;
          credentials = await this.client.authorize(credentials.apiKey);
          await persist();
          return get();
        }
      };
      if (c.activities) {
        for (
          let position = checkpoint?.nextWindow ?? 0;
          position < windows.length;
          position++
        ) {
          const window = windows[position];
          for (let start = 0; start < 1000; start += 100) {
            await persist();
            const incidentId = job.retryIncidentId;
            const readPage = incidentId
              ? () => this.retryActivities(c.id, incidentId)
              : request;
            const activities = await readPage(() =>
              this.client.activities(
                credentials,
                window.startDate,
                window.endDate,
                start,
              ),
            );
            const blocked = await this.quarantinedActivities(
              c.id,
              activities.map((activity) => activity.activityId),
            );
            for (const activity of activities) {
              if (blocked.has(activity.activityId)) {
                result.failed++;
                continue;
              }
              await persist();
              let incident: ReturnType<typeof personalActivityIncident> = null;
              let occurrence = true;
              try {
                const identity = {
                  connectionId: c.id,
                  externalId: activity.activityId,
                };
                const old = await this.prisma.garminPersonalItem.findUnique({
                  where: { connectionId_externalId: identity },
                });
                const saved = old
                  ? { item: old, created: false }
                  : await this.importDownloadedActivity(
                      owned,
                      activity.activityId,
                      activity.activityName ?? 'Garmin',
                      () =>
                        request(() =>
                          this.client.download(
                            credentials,
                            activity.activityId,
                          ),
                        ),
                    );
                // Like a webhook import: coach notice, weather, push and AI
                // summary. A retry of an earlier run's processing stays quiet.
                const isNew = job.automatic === true && saved.created;
                incident = personalActivityReceiptIncident(
                  saved.item.skipReason,
                  saved.item.needsReview,
                );
                // A retained unsupported/review receipt is an observation, not
                // another attempted import of that file.
                occurrence = !old;
                if (saved.item.skipReason === SPORT_EXCLUDED) result.filtered++;
                else if (saved.item.skipReason) result.skipped++;
                else if (saved.item.needsReview) result.needsReview++;
                else if (saved.created) result.imported++;
                else result.matched++;
                if (
                  saved.item.processingPending &&
                  saved.item.eventActivityId
                ) {
                  try {
                    const a = await this.prisma.eventActivity.findUniqueOrThrow(
                      {
                        where: { eventActivityId: saved.item.eventActivityId },
                      },
                    );
                    if (isNew)
                      this.emitter?.emit(
                        CoachActivityNoticeEvent.SLUG,
                        new CoachActivityNoticeEvent({
                          eventId: a.eventId,
                          kind: 'ACTIVITY',
                          deliveryKey: `import:${a.eventId}`,
                        }),
                      );
                    await this.processing.addActivityProcessingJob(
                      a.eventActivityId,
                      a.eventId,
                      !isNew,
                    );
                    await this.prisma.garminPersonalItem.update({
                      where: { id: saved.item.id },
                      data: { processingPending: false },
                    });
                  } catch {
                    result.pending++;
                    incident = {
                      stage: 'processing',
                      reason: 'processing_pending',
                    };
                    occurrence = true;
                  }
                }
              } catch (error) {
                const original =
                  error instanceof PersonalActivityImportFailure
                    ? error.original
                    : error;
                const failure = personalActivityIncident(error);
                if (failure)
                  await this.recordIncident(
                    owned,
                    activity,
                    window,
                    failure,
                    true,
                  );
                if (
                  original instanceof GarminPersonalError &&
                  original.code !== 'invalid_response' &&
                  original.code !== 'access_denied'
                )
                  throw original;
                result.failed++;
                continue;
              }
              if (incident)
                await this.recordIncident(
                  owned,
                  activity,
                  window,
                  incident,
                  occurrence,
                );
              else await this.resolveIncident(owned, activity.activityId);
            }
            if (activities.length < 100) break;
            if (start === 900) result.truncated = true;
          }
          // Advance only after a complete window. A crash inside a window
          // leaves that window eligible to be searched again.
          const advanced =
            await this.prisma.garminPersonalConnection.updateMany({
              where: { id: c.id, version: c.version, leaseId },
              data: {
                activityCheckpoint: json({
                  version: job.version,
                  startDate: job.startDate,
                  endDate: job.endDate,
                  nextWindow: position + 1,
                  result,
                }),
                result: json(result),
              },
            });
          if (!advanced.count) throw new GarminPersonalError('key_required');
        }
      }
      const partial =
        result.failed > 0 ||
        result.needsReview > 0 ||
        result.pending > 0 ||
        result.truncated;
      await this.prisma.garminPersonalConnection.updateMany({
        where: { id: c.id, version: c.version, leaseId },
        data: {
          status: partial ? 'partial' : 'completed',
          result: json(result),
          activityCheckpoint: Prisma.DbNull,
          lastSyncedAt: new Date(),
          leaseId: null,
          leaseUntil: null,
        },
      });
      return result;
    } catch (error) {
      const code =
        error instanceof GarminPersonalError ? error.code : 'unavailable';
      const retryAfterMs =
        error instanceof GarminPersonalError ? error.retryAfterMs : undefined;
      const wait =
        code === 'rate_limited'
          ? (retryAfterMs ?? PERSONAL_ACTIVITY_RETRY_DELAY_MS)
          : attempt.retryDelayMs;
      const retryAt = Date.now() + wait;
      const expired =
        code !== 'key_required' &&
        code !== 'cancelled' &&
        retryAt >= attempt.retryDeadline;
      const terminal =
        code === 'key_required' ||
        code === 'cancelled' ||
        expired ||
        (code === 'rate_limited'
          ? (job.rateLimitRetries ?? 0) >= MAX_ACTIVITY_RATE_LIMIT_RETRIES
          : attempt.finalAttempt);
      await this.prisma.garminPersonalConnection.updateMany({
        where: { id: c.id, version: c.version, leaseId },
        data: {
          status:
            code === 'key_required'
              ? 'key_required'
              : terminal
                ? 'failed'
                : 'queued',
          error: code,
          ...(expired ? { version: { increment: 1 } } : {}),
          result: json(result),
          leaseId: null,
          leaseUntil: null,
          queuedAt: terminal ? null : new Date(retryAt),
        },
      });
      if (expired) throw new PersonalActivityRetryExpired(code, retryAfterMs);
      throw new GarminPersonalError(code, retryAfterMs);
    }
  }
}
