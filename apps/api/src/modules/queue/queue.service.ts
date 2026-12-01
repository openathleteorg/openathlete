import { type IRedisClient, Queue } from 'bullmq';
import { createHash, randomUUID } from 'node:crypto';

import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';

import { ProviderAccount } from '@openathlete/database';

import { ImportedActivity } from '../providers-sync/base/provider-import.interface';

export interface ActivityImportJobData {
  providerAccountId: number;
  activity: ImportedActivity;
  bulkImport?: boolean;
}

export const WEBHOOK_FIT_IMPORT_QUEUE = 'webhook-fit-import';
const WEBHOOK_FIT_UPLOAD_TTL = 3 * 60 * 60;
const WEBHOOK_FIT_UPLOAD_LIMIT = 3;

// Use Redis time so all API instances agree on which payloads have expired.
const stageWebhookFit = {
  numberOfKeys: 2,
  lua: `
    local now = redis.call('TIME')
    local ms = now[1] * 1000 + math.floor(now[2] / 1000)
    redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ms)
    if redis.call('ZSCORE', KEYS[1], ARGV[3]) then return 1 end
    if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[1]) then return 0 end
    redis.call('SET', KEYS[2], ARGV[4], 'EX', ARGV[2])
    redis.call('ZADD', KEYS[1], ms + ARGV[2] * 1000, ARGV[3])
    redis.call('EXPIRE', KEYS[1], ARGV[2])
    return 1
  `,
};
const releaseWebhookFit = {
  numberOfKeys: 2,
  lua: `
    redis.call('ZREM', KEYS[1], ARGV[1])
    return redis.call('DEL', KEYS[2])
  `,
};

export interface WebhookFitImportJobData {
  uploadId: string;
  userId: number;
}

export interface ProviderFullImportJobData {
  providerAccountId: number;
  /** ISO date: only the activities since then, not the whole history */
  since?: string;
}

/** One entry of a Garmin ping or push notification */
export interface GarminNotificationJobData {
  /** The list key of the notification: activities, dailies, activityFiles... */
  summaryType: string;
  userId: string;
  /** Ping: where to pull the data. Push: absent, the entry is the data. */
  callbackURL?: string;
  entry: Record<string, unknown>;
}

/** A Suunto webhook, handled out of the request: Suunto waits 2 seconds */
export type SuuntoNotificationJobData =
  | { kind: 'workout'; username: string | null; workoutKey: string }
  | {
      kind: 'metrics';
      providerAccountId: number;
      /** Epoch milliseconds; the sync runs up to now */
      from: number;
    };

/** Polar work, out of the webhook and spread away from Polar's quota */
export type PolarNotificationJobData =
  | { kind: 'exercise'; providerAccountId: number; exerciseId: string }
  | { kind: 'sync'; providerAccountId: number }
  | { kind: 'metrics'; providerAccountId: number };

/** COROS has no webhooks: its activities and metrics are polled */
export type CorosSyncJobData =
  | { kind: 'sync'; providerAccountId: number }
  | { kind: 'metrics'; providerAccountId: number }
  | {
      kind: 'history-batch';
      providerAccountId: number;
      activities: ImportedActivity[];
    };

const POLAR_WEBHOOK_SECRET_KEY = 'openathlete:polar:webhook-secret';

/** Removal of an athlete's activities saved twice, from two sources */
export interface DuplicateActivitiesJobData {
  athleteId: number;
}

/** Writing OpenAthlete's analysis into a Strava activity's description */
export interface StravaDescriptionJobData {
  providerAccountId: number;
  stravaActivityId: string;
  /** The saved activity read, possibly a copy from another source */
  eventActivityId: number;
}

/** TRIMP of all an athlete's activities, after HR max or resting HR changed */
export interface TrainingLoadRecalcJobData {
  athleteId: number;
}

export interface ActivityProcessingJobData {
  eventActivityId: number;
  eventId: number;
  bulkImport?: boolean;
}

@Injectable()
export class QueueService {
  private webhookRedis?: IRedisClient;
  private readonly logger = new Logger(QueueService.name);

  constructor(
    @InjectQueue('activity-import')
    private readonly activityImportQueue: Queue<ActivityImportJobData>,
    @InjectQueue(WEBHOOK_FIT_IMPORT_QUEUE)
    private readonly webhookFitImportQueue: Queue<WebhookFitImportJobData>,
    @InjectQueue('activity-processing')
    private readonly activityProcessingQueue: Queue<ActivityProcessingJobData>,
    @InjectQueue('provider-full-import')
    private readonly fullImportQueue: Queue<ProviderFullImportJobData>,
    @InjectQueue('garmin-notification')
    private readonly garminNotificationQueue: Queue<GarminNotificationJobData>,
    @InjectQueue('suunto-notification')
    private readonly suuntoNotificationQueue: Queue<SuuntoNotificationJobData>,
    @InjectQueue('polar-notification')
    private readonly polarNotificationQueue: Queue<PolarNotificationJobData>,
    @InjectQueue('coros-sync')
    private readonly corosSyncQueue: Queue<CorosSyncJobData>,
    @InjectQueue('duplicate-activities')
    private readonly duplicateActivitiesQueue: Queue<DuplicateActivitiesJobData>,
    @InjectQueue('strava-description')
    private readonly stravaDescriptionQueue: Queue<StravaDescriptionJobData>,
    @InjectQueue('training-load-recalc')
    private readonly trainingLoadRecalcQueue: Queue<TrainingLoadRecalcJobData>,
  ) {}

  async addWebhookFitImportJob(userId: number, file: Buffer, name: string) {
    const uploadId = randomUUID();
    const redis = await this.webhookFitClient();
    const stagedUpload = JSON.stringify({
      name,
      file: file.toString('base64'),
    });
    let accepted: number;
    try {
      accepted = await redis.runCommand('stageWebhookFit', [
        this.webhookFitReservationsKey(userId),
        this.webhookFitUploadKey(uploadId),
        WEBHOOK_FIT_UPLOAD_LIMIT,
        WEBHOOK_FIT_UPLOAD_TTL,
        uploadId,
        stagedUpload,
      ]);
    } catch (error) {
      // A staging reply can be lost after Redis has reserved the slot.
      await this.deleteWebhookFitUpload(uploadId, userId).catch(
        () => undefined,
      );
      throw error;
    }
    if (!accepted)
      throw new ThrottlerException('Too many outstanding FIT uploads');
    try {
      await this.webhookFitImportQueue.add(
        'import',
        { uploadId, userId },
        {
          jobId: uploadId,
          // Keep recent completion records for lost enqueue acknowledgements.
          removeOnComplete: { age: 600, count: 1000 },
        },
      );
    } catch (error) {
      // A retained job confirms acceptance even if the client missed the reply.
      const job = await this.webhookFitImportQueue.getJob(uploadId);
      if (!job) {
        await this.deleteWebhookFitUpload(uploadId, userId).catch(
          () => undefined,
        );
        throw error;
      }
    }
  }

  async getWebhookFitUpload(uploadId: string) {
    const redis = await this.webhookFitImportQueue.client;
    const upload = await redis.get(this.webhookFitUploadKey(uploadId));
    if (!upload) return null;
    const { name, file }: { name: string; file: string } = JSON.parse(upload);
    return { name, file: Buffer.from(file, 'base64') };
  }

  async deleteWebhookFitUpload(uploadId: string, userId: number) {
    const redis = await this.webhookFitClient();
    await redis.runCommand('releaseWebhookFit', [
      this.webhookFitReservationsKey(userId),
      this.webhookFitUploadKey(uploadId),
      uploadId,
    ]);
  }

  private async webhookFitClient() {
    const redis = await this.webhookFitImportQueue.client;
    if (this.webhookRedis !== redis) {
      redis.defineCommand('stageWebhookFit', stageWebhookFit);
      redis.defineCommand('releaseWebhookFit', releaseWebhookFit);
      this.webhookRedis = redis;
    }
    return redis;
  }

  private webhookFitReservationsKey(userId: number) {
    return `openathlete:webhook-fit-staged:${userId}`;
  }

  private webhookFitUploadKey(uploadId: string) {
    return `openathlete:webhook-fit-upload:${uploadId}`;
  }

  /**
   * Waits a minute so that HR max and resting HR typed one after the other
   * make one run, not two: a job still waiting absorbs the next request.
   *
   * Never throws: callers have already saved the metrics, and a provider
   * sync failing here would be retried with a profile already complete, so
   * the recalculation would never be queued. The loads stay as they are.
   */
  async addTrainingLoadRecalcJob(athleteId: number): Promise<void> {
    try {
      await this.queueTrainingLoadRecalc(athleteId);
    } catch (error) {
      this.logger.error(
        `Could not queue the training load recalculation for athlete ${athleteId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async queueTrainingLoadRecalc(athleteId: number): Promise<void> {
    // Two ids, so that requests during a run collapse into one follow-up
    const ids = [
      `training-load-recalc-${athleteId}`,
      `training-load-recalc-${athleteId}-next`,
    ];
    const jobs = await Promise.all(
      ids.map((id) => this.trainingLoadRecalcQueue.getJob(id)),
    );
    const states = await Promise.all(jobs.map((job) => job?.getState()));
    if (states.some((state) => state === 'delayed' || state === 'waiting')) {
      return;
    }
    // A run under way reads the values it started with: the other id queues
    // the next one. A finished run only holds its id, which is taken over
    const free = states.findIndex((state) => state !== 'active');
    if (free === -1) return;
    await jobs[free]?.remove();
    await this.trainingLoadRecalcQueue.add(
      'recalc',
      { athleteId },
      { jobId: ids[free], delay: 60_000 },
    );
  }

  /**
   * One job per Strava activity: the import and a duplicate skip of the same
   * workout queue it once.
   */
  async addStravaDescriptionJob(
    data: StravaDescriptionJobData,
    delayMs: number,
  ): Promise<void> {
    await this.stravaDescriptionQueue.add('write', data, {
      jobId: `strava-description-${data.stravaActivityId}`,
      delay: delayMs,
    });
  }

  async addCorosSyncJob(providerAccountId: number, delayMs = 0): Promise<void> {
    await this.corosSyncQueue.add(
      'sync',
      { kind: 'sync', providerAccountId },
      {
        jobId: `coros-sync-${providerAccountId}-${Math.floor(Date.now() / 1_800_000)}`,
        delay: delayMs,
      },
    );
  }

  async addCorosMetricsJob(
    providerAccountId: number,
    delayMs = 0,
  ): Promise<void> {
    await this.corosSyncQueue.add(
      'metrics',
      { kind: 'metrics', providerAccountId },
      {
        jobId: `coros-metrics-${providerAccountId}-${Math.floor(Date.now() / 3_600_000)}`,
        delay: delayMs,
      },
    );
  }

  /** History comes in daily batches: see CorosProviderService.queueFullImport */
  async addCorosHistoryBatchJob(
    providerAccountId: number,
    activities: ImportedActivity[],
    delayMs: number,
  ): Promise<void> {
    await this.corosSyncQueue.add(
      'history-batch',
      { kind: 'history-batch', providerAccountId, activities },
      { delay: delayMs },
    );
  }

  /** Polar may notify an exercise twice: import it once */
  async addPolarExerciseJob(
    providerAccountId: number,
    exerciseId: string,
  ): Promise<void> {
    await this.polarNotificationQueue.add(
      'exercise',
      { kind: 'exercise', providerAccountId, exerciseId },
      { jobId: `polar-exercise-${exerciseId}` },
    );
  }

  async addPolarSyncJob(providerAccountId: number, delayMs = 0): Promise<void> {
    await this.polarNotificationQueue.add(
      'sync',
      { kind: 'sync', providerAccountId },
      {
        jobId: `polar-sync-${providerAccountId}-${Math.floor(Date.now() / 3_600_000)}-${delayMs}`,
        delay: delayMs,
      },
    );
  }

  /** The delay gathers the events of a watch sync into one request set */
  async addPolarMetricsJob(
    providerAccountId: number,
    delayMs = 60_000,
  ): Promise<void> {
    await this.polarNotificationQueue.add(
      'metrics',
      { kind: 'metrics', providerAccountId },
      {
        jobId: `polar-metrics-${providerAccountId}-${Math.floor((Date.now() + delayMs) / 60_000)}`,
        delay: delayMs,
      },
    );
  }

  /**
   * Polar shows a webhook's signing key once. The API verifies with what the
   * worker may have created, so the key lives in Redis, which both share.
   */
  async getPolarWebhookSecret(): Promise<string | null> {
    const redis = await this.polarNotificationQueue.client;
    return redis.get(POLAR_WEBHOOK_SECRET_KEY);
  }

  async setPolarWebhookSecret(secret: string): Promise<void> {
    const redis = await this.polarNotificationQueue.client;
    await redis.set(POLAR_WEBHOOK_SECRET_KEY, secret);
  }

  /** Suunto retries a webhook it thinks failed: import the workout once */
  async addSuuntoWorkoutJob(
    username: string | null,
    workoutKey: string,
  ): Promise<void> {
    await this.suuntoNotificationQueue.add(
      'workout',
      { kind: 'workout', username, workoutKey },
      { jobId: `suunto-workout-${workoutKey}` },
    );
  }

  /**
   * Sync an account's 24/7 data. Suunto sends a webhook per batch of
   * samples: the delay gathers a burst into one sync, which waiting jobs
   * with the same id join.
   */
  async addSuuntoMetricsJob(
    providerAccountId: number,
    from: number,
    delayMs = 60_000,
  ): Promise<void> {
    await this.suuntoNotificationQueue.add(
      'metrics',
      { kind: 'metrics', providerAccountId, from },
      {
        jobId: `suunto-metrics-${providerAccountId}-${Math.floor((Date.now() + delayMs) / 60_000)}`,
        delay: delayMs,
      },
    );
  }

  /**
   * Queue Garmin notifications, so the webhook answers within Garmin's 30
   * seconds and a restart loses none: callback URLs stay valid for 7 days
   * (activity files: 24 hours).
   */
  async addGarminNotificationJobs(
    notifications: GarminNotificationJobData[],
  ): Promise<void> {
    if (notifications.length === 0) return;
    await this.garminNotificationQueue.addBulk(
      notifications.map((data) => ({
        name: data.summaryType,
        data,
        // Garmin resends a notification it thinks failed: process it once
        opts: {
          jobId: `garmin-${createHash('sha256')
            .update(
              JSON.stringify([
                data.summaryType,
                data.userId,
                data.callbackURL ?? data.entry,
              ]),
            )
            .digest('hex')}`,
        },
      })),
    );
  }

  /**
   * Queue the historical import of a provider account. Listing years of
   * activities takes minutes and many rate-limited provider calls, so it runs
   * in the worker rather than in the HTTP request.
   */
  async addFullImportJob(
    providerAccountId: number,
    { since }: { since?: Date } = {},
  ): Promise<void> {
    const jobId = `full-import-${providerAccountId}`;
    // A finished job keeps its id until it expires: remove it so a new
    // import can be queued (an active one is left alone)
    const existing = await this.fullImportQueue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (state !== 'completed' && state !== 'failed') {
        return;
      }
      await existing.remove();
    }
    await this.fullImportQueue.add(
      'full-import',
      { providerAccountId, ...(since && { since: since.toISOString() }) },
      { jobId },
    );
  }

  /**
   * Queue the removal of an athlete's duplicate activities. A removal
   * already waiting or running covers a second request.
   */
  async addDuplicateActivitiesJob(athleteId: number): Promise<void> {
    const jobId = `duplicate-activities-${athleteId}`;
    const existing = await this.duplicateActivitiesQueue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (state !== 'completed' && state !== 'failed') return;
      await existing.remove();
    }
    await this.duplicateActivitiesQueue.add(
      'remove-duplicates',
      { athleteId },
      { jobId },
    );
  }

  private calculatePriority(startDate: string | Date): number {
    const activityDate = new Date(startDate);
    const now = new Date();
    const daysDiff = Math.max(
      0,
      Math.floor(
        (now.getTime() - activityDate.getTime()) / (1000 * 60 * 60 * 24),
      ),
    );
    return Math.min(2097152, Math.min(daysDiff, 200) * 10000);
  }

  async addActivityImportJob(
    account: ProviderAccount,
    activity: ImportedActivity,
    bulkImport = false,
  ): Promise<void> {
    try {
      const priority = this.calculatePriority(activity.startDate);
      const jobId = `import-${account.provider}-${activity.externalId}`;

      let existingJob;
      try {
        existingJob = await this.activityImportQueue.getJob(jobId);
      } catch (error) {
        this.logger.error(
          `Failed to check for existing job ${jobId}: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw error;
      }

      if (existingJob) {
        try {
          const state = await existingJob.getState();
          if (state === 'completed' || state === 'failed') {
            await existingJob.remove();
          } else {
            return;
          }
        } catch (error) {
          this.logger.error(
            `Failed to check/remove existing job ${jobId}: ${error instanceof Error ? error.message : String(error)}`,
          );
          throw error;
        }
      }

      await this.activityImportQueue.add(
        'import',
        {
          providerAccountId: account.providerAccountId,
          activity,
          bulkImport,
        },
        {
          priority,
          jobId,
        },
      );
    } catch (error) {
      this.logger.error(
        `Failed to add activity import job for ${activity.externalId}: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      throw error;
    }
  }

  async addActivityImportJobs(
    account: ProviderAccount,
    activities: ImportedActivity[],
    bulkImport = false,
  ): Promise<void> {
    try {
      const sortedActivities = [...activities].sort(
        (a, b) =>
          new Date(b.startDate).getTime() - new Date(a.startDate).getTime(),
      );

      const jobsToAdd: Array<{
        name: string;
        data: ActivityImportJobData;
        opts: { priority: number; jobId: string };
      }> = [];

      for (const activity of sortedActivities) {
        const jobId = `import-${account.provider}-${activity.externalId}`;
        let existingJob;
        try {
          existingJob = await this.activityImportQueue.getJob(jobId);
        } catch (error) {
          this.logger.error(
            `Failed to check for existing job ${jobId}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }

        if (existingJob) {
          try {
            const state = await existingJob.getState();
            if (state === 'completed' || state === 'failed') {
              await existingJob.remove();
            } else {
              continue;
            }
          } catch (error) {
            this.logger.error(
              `Failed to check/remove existing job ${jobId}: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }

        const priority = this.calculatePriority(activity.startDate);
        jobsToAdd.push({
          name: 'import',
          data: {
            providerAccountId: account.providerAccountId,
            activity,
            bulkImport,
          },
          opts: {
            priority,
            jobId,
          },
        });
      }

      if (jobsToAdd.length === 0) {
        return;
      }

      await this.activityImportQueue.addBulk(jobsToAdd);

      this.logger.log(
        `Added ${jobsToAdd.length} activity import jobs for provider ${account.provider}`,
      );
    } catch (error) {
      this.logger.error(
        `Failed to add activity import jobs for provider ${account.provider}: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      throw error;
    }
  }

  async addActivityProcessingJob(
    eventActivityId: number,
    eventId: number,
    bulkImport = false,
  ): Promise<void> {
    try {
      await this.activityProcessingQueue.add('process', {
        eventActivityId,
        eventId,
        bulkImport,
      });
    } catch (error) {
      this.logger.error(
        `Failed to add activity processing job for eventActivityId ${eventActivityId}: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      throw error;
    }
  }

  async getQueueStats() {
    const [importStats, processingStats] = await Promise.all([
      this.activityImportQueue.getJobCounts(),
      this.activityProcessingQueue.getJobCounts(),
    ]);

    return {
      'activity-import': importStats,
      'activity-processing': processingStats,
    };
  }
}
