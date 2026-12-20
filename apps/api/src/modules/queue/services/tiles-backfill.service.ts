import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';

import { Prisma } from '@openathlete/database';

import {
  TILES_VERSION,
  TilesProcessor,
} from '../../core/services/pipeline/processors/tiles.processor';
import { PrismaService } from '../../prisma/services/prisma.service';

const BATCH_SIZE = 50;

/** Recordings saved outside the pipeline are caught up with from here */
const SWEEP_INTERVAL_MS = 30 * 60 * 1000;

/**
 * Reads the map tiles and lines of the activities that have none yet, or were read
 * with an older version: the whole history once, when the tile explorer
 * arrives on an instance. Runs on the containers that process activities, a
 * batch at a time, at startup and then regularly.
 */
@Injectable()
export class TilesBackfillService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(TilesBackfillService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly tiles: TilesProcessor,
  ) {}

  onApplicationBootstrap() {
    this.sweep();
    this.timer = setInterval(() => this.sweep(), SWEEP_INTERVAL_MS);
    this.timer.unref();
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  private sweep() {
    if (this.running) return;
    this.running = true;
    // Not awaited: the backfill must not delay startup
    void this.run()
      .catch((error: unknown) =>
        this.logger.error(
          `Tiles backfill stopped: ${error instanceof Error ? error.message : String(error)}`,
        ),
      )
      .finally(() => {
        this.running = false;
      });
  }

  async run(): Promise<number> {
    let done = 0;
    for (;;) {
      const batch = await this.prisma.eventActivity.findMany({
        where: {
          stream: { not: Prisma.DbNull },
          OR: [
            { tiles: { is: null } },
            { tiles: { version: { lt: TILES_VERSION } } },
          ],
        },
        select: { eventActivityId: true, eventId: true },
        take: BATCH_SIZE,
      });
      if (batch.length === 0) break;
      for (const ctx of batch) {
        try {
          await this.tiles.run(ctx);
        } catch (error) {
          this.logger.warn(
            `Tiles of activity ${ctx.eventActivityId} could not be read: ${error instanceof Error ? error.message : String(error)}`,
          );
          // Failed: an empty row, not to retry forever
          await this.tiles.save(ctx.eventActivityId, [], null);
        }
        done++;
        // The worker also runs import jobs: let them through
        await new Promise((resolve) => setImmediate(resolve));
      }
    }
    if (done > 0) {
      this.logger.log(`Read the map tiles of ${done} activities`);
    }
    return done;
  }
}
