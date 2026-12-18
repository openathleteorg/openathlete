import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';

import { activityDayStart } from '../../core/helpers/training-load';
import { PrismaService } from '../../prisma/services/prisma.service';

const BATCH_SIZE = 50;

/**
 * Version of the day that training load entries are bucketed under: entries
 * written under an older version are re-bucketed once, in the background, by
 * TrainingLoadBackfillService.
 */
export const LOAD_BUCKETING_VERSION = 1;

/**
 * Re-buckets the training load entries written under the UTC-day convention
 * onto the athlete's local day, the way calculateActivityLoad buckets new
 * ones. Runs on the containers that process activities, a batch at a time, at
 * startup; the version column marks the activities it has visited, so a
 * restart resumes where it stopped.
 *
 * Only the dates are rewritten, the values stay as computed: recomputing them
 * from the current data is what the recalculate endpoint is for.
 *
 * New activities are not stamped at write time the way intensity or records
 * are: they are born bucketed locally, so the backfill visits each once and
 * marks it without rewriting anything. Stamping on write would save that one
 * no-op visit but reach into the scoring path for no correctness gain.
 */
@Injectable()
export class TrainingLoadBackfillService implements OnApplicationBootstrap {
  private readonly logger = new Logger(TrainingLoadBackfillService.name);

  constructor(private readonly prisma: PrismaService) {}

  onApplicationBootstrap() {
    // Not awaited: the backfill must not delay startup
    void this.run().catch((error: unknown) =>
      this.logger.error(
        `Training load backfill stopped: ${error instanceof Error ? error.message : String(error)}`,
      ),
    );
  }

  async run(): Promise<number> {
    let done = 0;
    for (;;) {
      const batch = await this.prisma.eventActivity.findMany({
        where: {
          loadBucketingVersion: { lt: LOAD_BUCKETING_VERSION },
          trainingLoadEntries: { some: {} },
        },
        select: {
          eventActivityId: true,
          event: {
            select: {
              startDate: true,
              athlete: { select: { user: { select: { timeZone: true } } } },
            },
          },
          trainingLoadEntries: {
            select: { trainingLoadEntryId: true, date: true },
          },
        },
        orderBy: { eventActivityId: 'asc' },
        take: BATCH_SIZE,
      });
      if (batch.length === 0) break;
      for (const activity of batch) {
        try {
          const day = activityDayStart(
            activity.event.startDate,
            activity.event.athlete?.user?.timeZone,
          );
          for (const entry of activity.trainingLoadEntries) {
            if (entry.date.getTime() !== day.getTime()) {
              await this.prisma.trainingLoadEntry.update({
                where: { trainingLoadEntryId: entry.trainingLoadEntryId },
                data: { date: day },
              });
            }
          }
        } catch (error) {
          this.logger.warn(
            `Training load of activity ${activity.eventActivityId} could not be re-bucketed: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
        // Done, or failed: mark it rather than retrying it forever
        await this.prisma.eventActivity.update({
          where: { eventActivityId: activity.eventActivityId },
          data: { loadBucketingVersion: LOAD_BUCKETING_VERSION },
        });
        done++;
        // The worker also runs import jobs: let them through
        await new Promise((resolve) => setImmediate(resolve));
      }
    }
    if (done > 0)
      this.logger.log(`Re-bucketed the training load of ${done} activities`);
    return done;
  }
}
