import { Job } from 'bullmq';

import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger, Optional, forwardRef } from '@nestjs/common';

import { AnalyticsService } from 'src/modules/analytics/analytics.service';
import { reportJobFailure } from 'src/modules/analytics/job-failure';

import {
  TilesProcessor,
  UNREAD_TILES,
  VIRTUAL_SPORTS,
} from '../../core/services/pipeline/processors/tiles.processor';
import { PrismaService } from '../../prisma/services/prisma.service';
import { TilesBackfillJobData } from '../queue.service';

/**
 * Reads the map tiles and lines of one athlete's history, once somebody
 * opens their maps. What is read is saved as it goes: a retry reads the
 * rest only.
 */
@Processor('tiles-backfill', { concurrency: 1 })
export class TilesBackfillProcessor extends WorkerHost {
  private readonly logger = new Logger(TilesBackfillProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => TilesProcessor))
    private readonly tiles: TilesProcessor,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {
    super();
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<TilesBackfillJobData>, error: Error) {
    reportJobFailure(this.analytics, job, error);
  }

  async process(job: Job<TilesBackfillJobData>): Promise<number> {
    // Listed once, the latest first: they are what the maps show first
    const activities = await this.prisma.eventActivity.findMany({
      where: {
        AND: [
          {
            event: { athleteId: job.data.athleteId },
            sport: { notIn: VIRTUAL_SPORTS },
          },
          UNREAD_TILES,
        ],
      },
      select: { eventActivityId: true, eventId: true },
      orderBy: { event: { startDate: 'desc' } },
    });
    for (const ctx of activities) {
      try {
        await this.tiles.run(ctx);
      } catch (error) {
        this.logger.warn(
          `Tiles of activity ${ctx.eventActivityId} could not be read: ${error instanceof Error ? error.message : String(error)}`,
        );
        // Failed: an empty row, not to retry forever
        await this.tiles.save(ctx.eventActivityId, [], null);
      }
      // The worker also runs import jobs: let them through
      await new Promise((resolve) => setImmediate(resolve));
    }
    return activities.length;
  }
}
