import { Queue } from 'bullmq';
import { createHash, randomUUID } from 'node:crypto';

import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';

import { ProviderAccount } from '@openathlete/database';
import {
  TrainingPlanApplyFailure,
  TrainingPlanApplyJobStatus,
  TrainingPlanApplyResult,
  TrainingPlanApplyTarget,
} from '@openathlete/shared';

import type {
  ApplyOptions,
  PlanToApply,
} from '../core/services/training-plan-library.service';
import { ImportedActivity } from '../providers-sync/base/provider-import.interface';

export interface ActivityImportJobData {
  providerAccountId: number;
  activity: ImportedActivity;
  bulkImport?: boolean;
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
  /** Sent by the former Garmin app, while an instance moves to another */
  legacy?: boolean;
}

/** A Suunto webhook, handled out of the request: Suunto waits 2 seconds */
export type SuuntoNotificationJobData =
  | { kind: 'workout'; username: string | null; workoutKey: string }
  /** Look again for titles written in the Suunto app since the import */
  | { kind: 'titles'; providerAccountId: number }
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

export interface Concept2NotificationJobData {
  providerAccountId: number;
  userId: string;
  resultId: string;
}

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

/** A library plan applied to several athletes, each in its own transaction */
export interface TrainingPlanApplyJobData {
  /** Who asked: only they can read the job */
  userId: number;
  plan: PlanToApply;
  targets: TrainingPlanApplyTarget[];
  options: ApplyOptions;
  /** Filled as athletes are done, so a retry skips them */
  results: TrainingPlanApplyResult[];
  /** Athletes skipped for a lasting reason, such as a deleted race */
  failures?: TrainingPlanApplyFailure[];
}

/** Sending a ride recorded in World to the athlete's Strava */
export interface StravaUploadJobData {
  providerAccountId: number;
  /** The activity's name on Strava */
  name: string;
  /** Names the file for Strava, which refuses the same one twice */
  externalId: string;
  /** The FIT file, base64: a ride is a few hundred kilobytes at most */
  fit: string;
}

/**
 * TRIMP of all an athlete's activities, after HR max or resting HR changed,
 * and the load of the sessions they still have to do
 */
export interface TrainingLoadRecalcJobData {
  athleteId: number;
  /**
   * Only the planned sessions: threshold HR, VMA, threshold pace and zones
   * enter their estimate, not the TRIMP of activities
   */
  plannedOnly?: boolean;
  /**
   * POWER_TSS of all an athlete's activities instead of TRIMP: setting,
   * changing or removing an FTP invalidates what POWER_TSS was scored
   * against (#256)
   */
  powerTss?: boolean;
}

/** Map tiles and lines of an athlete's history, for the statistics maps */
export interface TilesBackfillJobData {
  athleteId: number;
}

export interface ActivityProcessingJobData {
  eventActivityId: number;
  eventId: number;
  bulkImport?: boolean;
}

@Injectable()
export class QueueService {
  private readonly logger = new Logger(QueueService.name);

  constructor(
    @InjectQueue('activity-import')
    private readonly activityImportQueue: Queue<ActivityImportJobData>,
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
    @InjectQueue('concept2-notification')
    private readonly concept2NotificationQueue: Queue<Concept2NotificationJobData>,
    @InjectQueue('coros-sync')
    private readonly corosSyncQueue: Queue<CorosSyncJobData>,
    @InjectQueue('duplicate-activities')
    private readonly duplicateActivitiesQueue: Queue<DuplicateActivitiesJobData>,
    @InjectQueue('strava-description')
    private readonly stravaDescriptionQueue: Queue<StravaDescriptionJobData>,
    @InjectQueue('training-plan-apply')
    private readonly trainingPlanApplyQueue: Queue<TrainingPlanApplyJobData>,
    @InjectQueue('strava-upload')
    private readonly stravaUploadQueue: Queue<StravaUploadJobData>,
    @InjectQueue('training-load-recalc')
    private readonly trainingLoadRecalcQueue: Queue<TrainingLoadRecalcJobData>,
    @InjectQueue('tiles-backfill')
    private readonly tilesBackfillQueue: Queue<TilesBackfillJobData>,
  ) {}

  async addTrainingPlanApplyJob(
    data: Omit<TrainingPlanApplyJobData, 'results' | 'failures'>,
  ): Promise<string> {
    const job = await this.trainingPlanApplyQueue.add(
      'apply',
      { ...data, results: [], failures: [] },
      // Not BullMQ's counter: it starts again if Redis loses its data, and
      // a plan saved with an old id would then pass for this job's work
      { jobId: randomUUID() },
    );
    return String(job.id);
  }

  /** Null when the job is unknown, or someone else's */
  async getTrainingPlanApplyJob(
    jobId: string,
    userId: number,
  ): Promise<TrainingPlanApplyJobStatus | null> {
    // The state first: read after the data, it could say "completed" next to
    // results that still miss the last athlete, and the app stops asking then
    const state = await this.trainingPlanApplyQueue.getJobState(jobId);
    const job = await this.trainingPlanApplyQueue.getJob(jobId);
    if (!job || job.data.userId !== userId) return null;
    return {
      jobId,
      state: (['waiting', 'active', 'completed', 'failed'] as const).includes(
        state as 'waiting',
      )
        ? (state as TrainingPlanApplyJobStatus['state'])
        : state === 'delayed' || state === 'prioritized'
          ? 'waiting'
          : 'unknown',
      results: job.data.results,
      failures: job.data.failures ?? [],
      error: job.failedReason ?? null,
    };
  }

  /**
   * Waits a minute so that HR max and resting HR typed one after the other
   * make one run, not two: a job still waiting absorbs the next request.
   *
   * Never throws: callers have already saved the metrics, and a provider
   * sync failing here would be retried with a profile already complete, so
   * the recalculation would never be queued. The loads stay as they are.
   */
  async addTrainingLoadRecalcJob(
    athleteId: number,
    { plannedOnly = false }: { plannedOnly?: boolean } = {},
  ): Promise<void> {
    try {
      await this.queueTrainingLoadRecalc(athleteId, plannedOnly);
    } catch (error) {
      this.logger.error(
        `Could not queue the training load recalculation for athlete ${athleteId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * The POWER_TSS of all an athlete's activities after their FTP changed.
   * Same contract as addTrainingLoadRecalcJob: never throws, the metric is
   * already saved when this runs.
   */
  async addTrainingLoadPowerTssRecalcJob(athleteId: number): Promise<void> {
    try {
      await this.queueTrainingLoadPowerTssRecalc(athleteId);
    } catch (error) {
      this.logger.error(
        `Could not queue the POWER_TSS recalculation for athlete ${athleteId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Read-only progress for clients following metric imports and their derived loads. */
  async isTrainingLoadRecalculationPending(
    athleteId: number,
  ): Promise<boolean> {
    const ids = [
      `training-load-recalc-${athleteId}`,
      `training-load-recalc-${athleteId}-next`,
      `training-load-power-tss-recalc-${athleteId}`,
      `training-load-power-tss-recalc-${athleteId}-next`,
    ];
    const states = await Promise.all(
      ids.map(async (id) => {
        const job = await this.trainingLoadRecalcQueue.getJob(id);
        return job?.getState();
      }),
    );
    return states.some(
      (state) =>
        state === 'waiting' || state === 'delayed' || state === 'active',
    );
  }

  private async queueTrainingLoadRecalc(
    athleteId: number,
    plannedOnly: boolean,
  ): Promise<void> {
    // Two ids, so that requests during a run collapse into one follow-up
    const ids = [
      `training-load-recalc-${athleteId}`,
      `training-load-recalc-${athleteId}-next`,
    ];
    const jobs = await Promise.all(
      ids.map((id) => this.trainingLoadRecalcQueue.getJob(id)),
    );
    const states = await Promise.all(jobs.map((job) => job?.getState()));
    const pending = states.findIndex(
      (state) => state === 'delayed' || state === 'waiting',
    );
    if (pending !== -1) {
      // A run for the planned sessions only grows into a full one
      const job = jobs[pending];
      if (!plannedOnly && job?.data.plannedOnly) {
        await job.updateData({ athleteId });
      }
      return;
    }
    // A run under way reads the values it started with: the other id queues
    // the next one. A finished run only holds its id, which is taken over
    const free = states.findIndex((state) => state !== 'active');
    if (free === -1) return;
    await jobs[free]?.remove();
    await this.trainingLoadRecalcQueue.add(
      'recalc',
      plannedOnly ? { athleteId, plannedOnly } : { athleteId },
      { jobId: ids[free], delay: 60_000 },
    );
  }

  private async queueTrainingLoadPowerTssRecalc(
    athleteId: number,
  ): Promise<void> {
    // Own ids: a POWER_TSS recalculation must not collapse with a TRIMP one,
    // and a TRIMP run under way must not absorb it
    const ids = [
      `training-load-power-tss-recalc-${athleteId}`,
      `training-load-power-tss-recalc-${athleteId}-next`,
    ];
    const jobs = await Promise.all(
      ids.map((id) => this.trainingLoadRecalcQueue.getJob(id)),
    );
    const states = await Promise.all(jobs.map((job) => job?.getState()));
    const pending = states.findIndex(
      (state) => state === 'delayed' || state === 'waiting',
    );
    if (pending !== -1) return; // already queued: FTP changes collapse into one
    // A run under way reads the values it started with: the other id queues
    // the next one. A finished run only holds its id, which is taken over
    const free = states.findIndex((state) => state !== 'active');
    if (free === -1) return;
    await jobs[free]?.remove();
    await this.trainingLoadRecalcQueue.add(
      'recalc',
      { athleteId, powerTss: true },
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

  /** The same file queued twice is sent once: its id is the file's */
  async addStravaUploadJob(data: StravaUploadJobData): Promise<void> {
    await this.stravaUploadQueue.add('upload', data, {
      jobId: `strava-upload-${data.externalId}`,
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

  async addConcept2NotificationJob(
    data: Concept2NotificationJobData,
  ): Promise<void> {
    await this.concept2NotificationQueue.add('result-added', data, {
      jobId: `concept2-${data.providerAccountId}-${data.resultId}`,
    });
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

  /**
   * Suunto retries a webhook it thinks failed: the id gathers the
   * notifications of ten minutes. A later one, sent when the athlete edits
   * the workout, is its own job: a finished job keeps its id for a day.
   */
  async addSuuntoWorkoutJob(
    username: string | null,
    workoutKey: string,
  ): Promise<void> {
    await this.suuntoNotificationQueue.add(
      'workout',
      { kind: 'workout', username, workoutKey },
      {
        jobId: `suunto-workout-${workoutKey}-${Math.floor(Date.now() / 600_000)}`,
      },
    );
  }

  /**
   * Look again, after a delay, for the titles an account's athlete wrote in
   * the Suunto app. Jobs due within the same ten minutes are one.
   */
  async addSuuntoTitlesJob(
    providerAccountId: number,
    delayMs: number,
  ): Promise<void> {
    await this.suuntoNotificationQueue.add(
      'titles',
      { kind: 'titles', providerAccountId },
      {
        jobId: `suunto-titles-${providerAccountId}-${Math.floor((Date.now() + delayMs) / 600_000)}`,
        delay: delayMs,
      },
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

  /**
   * Queue the reading of an athlete's history for the maps. The app asks
   * again every few seconds while it lasts: one job at a time.
   *
   * Never throws: the maps answer with what is read already.
   */
  async addTilesBackfillJob(athleteId: number): Promise<void> {
    try {
      const jobId = `tiles-backfill-${athleteId}`;
      const existing = await this.tilesBackfillQueue.getJob(jobId);
      if (existing) {
        const state = await existing.getState();
        if (state !== 'completed' && state !== 'failed') return;
        await existing.remove();
      }
      await this.tilesBackfillQueue.add('read', { athleteId }, { jobId });
    } catch (error) {
      this.logger.error(
        `Could not queue the reading of map tiles for athlete ${athleteId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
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
