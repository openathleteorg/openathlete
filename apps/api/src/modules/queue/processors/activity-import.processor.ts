import { DelayedError, Job } from 'bullmq';

import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger, Optional, forwardRef } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { ConnectorProvider, EventType, SportType } from '@openathlete/database';
import { isSportExcluded } from '@openathlete/shared';

import { AnalyticsService } from 'src/modules/analytics/analytics.service';
import { reportJobFailure } from 'src/modules/analytics/job-failure';
import {
  STREAM_SELECT,
  hasStream,
} from 'src/modules/core/helpers/stored-stream';

import { CoachActivityNoticeEvent } from '../../../events/coach-activity-notice.event';
import {
  activityToTakeOver,
  moveActivityToAthlete,
} from '../../core/helpers/activity-owner';
import { ActivityDuplicateService } from '../../core/services/activity-duplicate.service';
import { PrismaService } from '../../prisma/services/prisma.service';
import {
  AFTER_DUPLICATE_DELAY_MS,
  ActivityDescriptionService,
} from '../../providers-sync/activity-description/activity-description.service';
import {
  ImportResult,
  ImportedActivity,
} from '../../providers-sync/base/provider-import.interface';
import { ActivityInProgressError } from '../../providers-sync/errors/activity-in-progress.error';
import { ProviderRateLimitError } from '../../providers-sync/errors/provider-rate-limit.error';
import {
  Concept2ProviderService,
  CorosProviderService,
  GarminProviderService,
  PolarProviderService,
  StravaProviderService,
  SuuntoProviderService,
} from '../../providers-sync/providers';
import { ActivityImportJobData, QueueService } from '../queue.service';

const FIRST_ACTIVITIES_REPORTED = 5;

@Processor('activity-import', {
  concurrency: 3,
})
export class ActivityImportProcessor extends WorkerHost {
  private readonly logger = new Logger(ActivityImportProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => StravaProviderService))
    private readonly stravaProviderService: StravaProviderService,
    @Inject(forwardRef(() => GarminProviderService))
    private readonly garminProviderService: GarminProviderService,
    @Inject(forwardRef(() => PolarProviderService))
    private readonly polarProviderService: PolarProviderService,
    @Inject(forwardRef(() => SuuntoProviderService))
    private readonly suuntoProviderService: SuuntoProviderService,
    @Inject(forwardRef(() => CorosProviderService))
    private readonly corosProviderService: CorosProviderService,
    private readonly queueService: QueueService,
    @Inject(forwardRef(() => ActivityDuplicateService))
    private readonly duplicates: ActivityDuplicateService,
    @Inject(forwardRef(() => Concept2ProviderService))
    private readonly concept2ProviderService: Concept2ProviderService,
    @Optional() private readonly emitter?: EventEmitter2,
    @Optional() private readonly analytics?: AnalyticsService,
    @Optional()
    @Inject(forwardRef(() => ActivityDescriptionService))
    private readonly descriptions?: ActivityDescriptionService,
  ) {
    super();
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<ActivityImportJobData>, error: Error) {
    reportJobFailure(this.analytics, job, error);
    this.logger.error(
      `Job ${job.id} (${job.data?.activity?.externalId || 'unknown'}) failed: ${error.message}`,
      error.stack,
    );
  }

  // A history import brings thousands of activities: only its first ones say
  // something, that the account works
  private async reportImport(
    account: { athleteId: number; provider: string },
    bulkImport?: boolean,
  ) {
    if (!this.analytics?.enabled) return;
    if (bulkImport) {
      const imported = await this.prisma.event.count({
        where: { athleteId: account.athleteId, type: EventType.ACTIVITY },
      });
      if (imported > FIRST_ACTIVITIES_REPORTED) return;
    }
    await this.analytics.captureForAthlete(
      account.athleteId,
      'activity_imported',
      { provider: account.provider, bulk: Boolean(bulkImport) },
    );
  }

  /**
   * The athlete's activity from another source (another provider, an
   * uploaded file) recording the same workout. An activity this source saved
   * before goes on to its provider, which updates or returns it as today.
   */
  private async savedCopy(
    account: { athleteId: number; provider: ConnectorProvider },
    activity: ImportedActivity,
  ) {
    return this.duplicates.findDuplicate(account.athleteId, {
      source: account.provider,
      // A queued activity comes back with its dates as strings
      startDate: new Date(activity.startDate),
      endDate: new Date(activity.endDate),
      movingTime: activity.duration ?? null,
    });
  }

  async process(job: Job<ActivityImportJobData>, token?: string) {
    const { providerAccountId, activity, bulkImport } = job.data;

    try {
      await job.updateProgress(10);

      const account = await this.prisma.providerAccount.findUnique({
        where: {
          providerAccountId: providerAccountId,
        },
      });

      // Disconnected or deleted while its activities waited in the queue, as
      // when an athlete leaves during a history import: nothing to import,
      // and retrying would only report hundreds of failures
      if (!account || account.status !== 'active') {
        this.logger.debug(
          `Skipping import for provider account ${providerAccountId}: ${account ? `account ${account.status}` : 'account deleted'}`,
        );
        return { success: true, skipped: 'account-inactive' };
      }

      if (!account.importActivitiesEnabled) {
        this.logger.debug(
          `Skipping import for provider account ${providerAccountId}: import disabled`,
        );
        return;
      }

      // The provider user connected another of our accounts before: their
      // activities follow them, and the import below finds this one theirs
      const takenOver = await activityToTakeOver(
        this.prisma,
        account,
        activity.externalId,
      );
      if (takenOver) {
        await moveActivityToAthlete(this.prisma, takenOver, account.athleteId);
        this.logger.log(
          `Moved ${account.provider} activity ${activity.externalId} to athlete ${account.athleteId}, who connected the same ${account.provider} account`,
        );
      }

      // An activity this source saved before goes on to its provider, which
      // updates or returns it: the sport filter and duplicates only stop new
      // ones, so changing the filter never removes anything
      const known = await this.prisma.eventActivity.findUnique({
        where: { externalId: activity.externalId },
        select: { eventActivityId: true },
      });

      // The one place every import path (history, webhooks, hourly sync)
      // goes through before saving. The receipt counts the skip once, however
      // often the provider sends the activity again
      if (!known && isSportExcluded(account.excludedSports, activity.sport)) {
        await this.prisma.providerSkippedImport.upsert({
          where: {
            providerAccountId_externalId: {
              providerAccountId: account.providerAccountId,
              externalId: activity.externalId,
            },
          },
          create: {
            providerAccountId: account.providerAccountId,
            externalId: activity.externalId,
            sport: activity.sport as SportType,
          },
          update: { sport: activity.sport as SportType },
        });
        this.logger.debug(
          `Skipping ${account.provider} activity ${activity.externalId}: ${activity.sport} is excluded by the account's sport filter`,
        );
        return { success: true, skipped: 'sport-filter' };
      }

      // Skipped rather than saved twice: a later sync or webhook of the same
      // activity comes here again and is skipped again
      const copy = known ? null : await this.savedCopy(account, activity);
      if (copy) {
        this.logger.debug(
          `Skipping ${account.provider} activity ${activity.externalId}: event ${copy.eventId} from another source records the same workout`,
        );
        // The athlete records with a watch that also syncs here: the Strava
        // activity is described from the copy already saved
        if (
          account.provider === ConnectorProvider.STRAVA &&
          !bulkImport &&
          this.descriptions
        ) {
          await this.descriptions
            .schedule({
              athleteId: account.athleteId,
              stravaActivityId: activity.externalId,
              eventActivityId: copy.eventActivityId,
              startDate: new Date(activity.startDate),
              delayMs: AFTER_DUPLICATE_DELAY_MS,
            })
            .catch((error: unknown) =>
              this.logger.warn(
                `Could not queue the Strava description of ${activity.externalId}: ${error instanceof Error ? error.message : String(error)}`,
              ),
            );
        }
        return { success: true, skipped: 'duplicate', eventId: copy.eventId };
      }

      await job.updateProgress(30);

      let result: ImportResult;
      if (account.provider === ConnectorProvider.STRAVA) {
        result = await this.stravaProviderService.importActivity(
          account,
          activity,
        );
      } else if (account.provider === ConnectorProvider.GARMIN) {
        result = await this.garminProviderService.importActivity(
          account,
          activity,
        );
      } else if (account.provider === ConnectorProvider.POLAR) {
        result = await this.polarProviderService.importActivity(
          account,
          activity,
        );
      } else if (account.provider === ConnectorProvider.SUUNTO) {
        result = await this.suuntoProviderService.importActivity(
          account,
          activity,
        );
      } else if (account.provider === ConnectorProvider.COROS) {
        result = await this.corosProviderService.importActivity(
          account,
          activity,
        );
      } else if (account.provider === ConnectorProvider.CONCEPT2) {
        result = await this.concept2ProviderService.importActivity(
          account,
          activity,
        );
      } else {
        throw new Error(
          `Provider ${account.provider} does not support activity import yet`,
        );
      }

      const { activity: savedActivity, created } = result;

      // Only the import that saved the activity announces it: a webhook
      // retry or a later sync of the same activity finds it already there
      if (!bulkImport && created && this.emitter) {
        this.emitter.emit(
          CoachActivityNoticeEvent.SLUG,
          new CoachActivityNoticeEvent({
            eventId: savedActivity.eventId,
            kind: 'ACTIVITY',
            deliveryKey: `import:${savedActivity.eventId}`,
          }),
        );
      }
      if (created) await this.reportImport(account, bulkImport);
      await job.updateProgress(60);

      const activityWithStream = await this.prisma.eventActivity.findUnique({
        where: { eventActivityId: savedActivity.eventActivityId },
        select: STREAM_SELECT,
      });

      // Records are computed by the processing pipeline queued below
      await job.updateProgress(90);

      if (
        account.provider === ConnectorProvider.GARMIN &&
        !(activityWithStream && hasStream(activityWithStream))
      ) {
        return {
          success: true,
          eventActivityId: savedActivity.eventActivityId,
          eventId: savedActivity.eventId,
          waitingForStream: true,
        };
      }

      await this.queueService.addActivityProcessingJob(
        savedActivity.eventActivityId,
        savedActivity.eventId,
        bulkImport,
      );

      return {
        success: true,
        eventActivityId: savedActivity.eventActivityId,
        eventId: savedActivity.eventId,
      };
    } catch (error) {
      // Out of quota: wait for it without spending an attempt, or the
      // activity would be lost after three refusals in a few minutes
      if (error instanceof ProviderRateLimitError && token) {
        await job.moveToDelayed(Date.now() + error.retryAfterMs, token);
        throw new DelayedError();
      }
      // Done rather than delayed: this job holds the totals so far, and the
      // next sync queues the activity again with those of the finished one
      if (error instanceof ActivityInProgressError) {
        this.logger.debug(`${error.message}; left to the next sync`);
        return { success: true, skipped: 'in-progress' };
      }
      this.logger.error(
        `Job ${job.id} failed: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      throw error;
    }
  }
}
