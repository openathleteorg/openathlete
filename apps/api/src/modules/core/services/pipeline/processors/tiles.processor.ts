import { Injectable } from '@nestjs/common';

import { Prisma, SportType } from '@openathlete/database';
import {
  ActivityStream,
  SPORT_TYPE,
  encodeTrack,
  simplifyTrack,
  trackTiles,
} from '@openathlete/shared';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { uncompressActivityStream } from '../../../helpers/activity-stream';
import { ActivityPipelineContext, ActivityProcessor } from '../types';

/**
 * Bump when the way tiles are read changes: activities read with an older
 * version, or never, are read when the athlete's maps are next opened
 * (TilesBackfillProcessor).
 */
export const TILES_VERSION = 2;

/**
 * A virtual outing has a position, on a course nobody was on: it visits no
 * tile and draws no line.
 */
export const VIRTUAL_SPORTS = [
  SPORT_TYPE.VIRTUAL_RIDE,
  SPORT_TYPE.VIRTUAL_RUN,
  SPORT_TYPE.VIRTUAL_ROW,
] as SportType[];

/** The recordings the maps still miss, never read or by an older version */
export const UNREAD_TILES: Prisma.EventActivityWhereInput = {
  stream: { not: Prisma.DbNull },
  OR: [{ tiles: { is: null } }, { tiles: { version: { lt: TILES_VERSION } } }],
};

/**
 * Reads the map tiles and the simplified line of a recording once, so the
 * tile explorer and the heatmap never read its stream.
 */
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
    const latlng = activity.stream
      ? (uncompressActivityStream(activity.stream as ActivityStream).latlng ??
        [])
      : [];
    const lines = simplifyTrack(latlng);
    await this.save(
      eventActivityId,
      trackTiles(latlng),
      lines.length ? encodeTrack(lines) : null,
    );
  }

  /** An activity without a position keeps an empty row: it was read */
  async save(eventActivityId: number, tiles: number[], track: string | null) {
    await this.prisma.activityTiles.upsert({
      where: { eventActivityId },
      create: { eventActivityId, tiles, track, version: TILES_VERSION },
      update: { tiles, track, version: TILES_VERSION },
    });
  }
}
