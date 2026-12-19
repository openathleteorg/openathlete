import { Injectable } from '@nestjs/common';

import { ActivityStream, trackTiles } from '@openathlete/shared';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { uncompressActivityStream } from '../../../helpers/activity-stream';
import { ActivityPipelineContext, ActivityProcessor } from '../types';

/**
 * Bump when the way tiles are read changes: activities read with an older
 * version, or never, are read in the background (TilesBackfillService).
 */
export const TILES_VERSION = 1;

/** Reads the map tiles of a recording once, so the explorer never has to. */
@Injectable()
export class TilesProcessor implements ActivityProcessor {
  name = 'tiles';

  constructor(private readonly prisma: PrismaService) {}

  async run({ eventActivityId }: ActivityPipelineContext) {
    const activity = await this.prisma.eventActivity.findUnique({
      where: { eventActivityId },
      select: { stream: true },
    });
    if (!activity) return;
    const tiles = activity.stream
      ? trackTiles(
          uncompressActivityStream(activity.stream as ActivityStream).latlng ??
            [],
        )
      : [];
    await this.save(eventActivityId, tiles);
  }

  /** An activity without a position keeps an empty row: it was read */
  async save(eventActivityId: number, tiles: number[]) {
    await this.prisma.activityTiles.upsert({
      where: { eventActivityId },
      create: { eventActivityId, tiles, version: TILES_VERSION },
      update: { tiles, version: TILES_VERSION },
    });
  }
}
