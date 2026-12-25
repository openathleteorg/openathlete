import { subject } from '@casl/ability';

import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';

import { Prisma, SportType } from '@openathlete/database';
import {
  GetStatisticsSectionQueryDto,
  MAPS_PREPARING_ABOVE,
  SPORT_GROUPS,
  StatisticsHeatmapDto,
  StatisticsTilesDto,
  largestCluster,
  largestSquare,
} from '@openathlete/shared';

import { validTimeZone } from 'src/common/utils/time-zone';
import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import {
  UNREAD_TILES,
  VIRTUAL_SPORTS,
} from 'src/modules/core/services/pipeline/processors/tiles.processor';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { QueueService } from 'src/modules/queue/queue.service';

/**
 * The most lines the heatmap draws, and the most characters they take
 * together: the latest recordings win. A line is two or three thousand
 * characters, so a long history would weigh several megabytes.
 */
export const HEATMAP_MAX_LINES = 1000;
export const HEATMAP_MAX_CHARACTERS = 2_000_000;

/** The tile explorer: the map tiles an athlete's recordings went through. */
@Injectable()
export class TileExplorerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
    @Inject(forwardRef(() => QueueService))
    private readonly queue: QueueService,
  ) {}

  /**
   * How many recordings are left to read. The history is read when its
   * athlete's maps are first opened, not for everyone at once; new
   * recordings are read as they are processed.
   */
  private async prepare(
    athleteId: number,
    activity: Prisma.EventActivityWhereInput,
  ) {
    const pending = await this.prisma.eventActivity.count({
      where: { AND: [activity, UNREAD_TILES] },
    });
    if (pending > 0) await this.queue.addTilesBackfillJob(athleteId);
    return { pending, preparing: pending > MAPS_PREPARING_ABOVE };
  }

  /**
   * The athlete's time zone, once the user may read them: the tiles show
   * where they live and train, as their activities do.
   */
  private async readableTimeZone(user: AuthUser, athleteId: number) {
    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId },
      include: { user: { select: { timeZone: true } } },
    });
    if (!athlete) throw new NotFoundException('Athlete not found');
    const ability = await this.abilities.getFor({ user });
    if (!ability.can('read', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to access this athlete');
    }
    return validTimeZone(athlete.user.timeZone);
  }

  /**
   * Every tile visited, with the largest square and cluster, and the tiles
   * first visited in the period. The sport narrows all of it; the period
   * only says which tiles are new.
   */
  async getTiles(
    user: AuthUser,
    { athleteId, from, to, sport, group }: GetStatisticsSectionQueryDto,
  ): Promise<StatisticsTilesDto> {
    const timeZone = await this.readableTimeZone(user, athleteId);
    const sports = sport ? [sport] : group ? SPORT_GROUPS[group] : [];
    const activity: Prisma.EventActivityWhereInput = {
      sport: {
        notIn: VIRTUAL_SPORTS,
        ...(sports.length ? { in: sports as SportType[] } : {}),
      },
      event: { athleteId },
    };
    const state = await this.prepare(athleteId, activity);
    if (state.preparing) {
      return {
        tiles: [],
        newTiles: [],
        square: null,
        cluster: [],
        years: [],
        ...state,
      };
    }
    const rows = await this.prisma.activityTiles.findMany({
      where: { tiles: { isEmpty: false }, eventActivity: activity },
      select: {
        tiles: true,
        eventActivity: { select: { event: { select: { startDate: true } } } },
      },
    });

    // Oldest first: the first activity through a tile is its first visit
    rows.sort(
      (a, b) =>
        a.eventActivity.event.startDate.getTime() -
        b.eventActivity.event.startDate.getTime(),
    );
    const yearOf = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
    });
    const visited = new Set<number>();
    const newTiles: number[] = [];
    const years = new Map<number, number>();
    for (const { tiles, eventActivity } of rows) {
      const { startDate } = eventActivity.event;
      const inPeriod = startDate >= from && startDate <= to;
      let first = 0;
      for (const tile of tiles) {
        if (visited.has(tile)) continue;
        visited.add(tile);
        first++;
        if (inPeriod) newTiles.push(tile);
      }
      if (first > 0) {
        const year = Number(yearOf.format(startDate));
        years.set(year, (years.get(year) ?? 0) + first);
      }
    }

    return {
      tiles: [...visited].sort((a, b) => a - b),
      newTiles: newTiles.sort((a, b) => a - b),
      square: largestSquare(visited),
      cluster: largestCluster(visited),
      years: [...years]
        .map(([year, tiles]) => ({ year, tiles }))
        .sort((a, b) => a.year - b.year),
      ...state,
    };
  }

  /**
   * The recordings of the period as simplified lines, oldest first, for the
   * heatmap. The sport narrows them as for the tiles.
   *
   * For the athlete alone: the lines show where outings start, usually at
   * home, which a coach does not get to see.
   */
  async getHeatmap(
    user: AuthUser,
    { athleteId, from, to, sport, group }: GetStatisticsSectionQueryDto,
  ): Promise<StatisticsHeatmapDto> {
    if (user.athlete?.athleteId !== athleteId) {
      throw new ForbiddenException('The heatmap is for the athlete only');
    }
    const sports = sport ? [sport] : group ? SPORT_GROUPS[group] : [];
    const activity: Prisma.EventActivityWhereInput = {
      sport: {
        notIn: VIRTUAL_SPORTS,
        ...(sports.length ? { in: sports as SportType[] } : {}),
      },
      event: { athleteId, startDate: { gte: from, lte: to } },
    };
    const state = await this.prepare(athleteId, activity);
    if (state.preparing) return { activities: [], total: 0, ...state };

    const where: Prisma.ActivityTilesWhereInput = {
      track: { not: null },
      eventActivity: activity,
    };
    const [rows, total] = await Promise.all([
      this.prisma.activityTiles.findMany({
        where,
        select: {
          track: true,
          eventActivity: {
            select: {
              sport: true,
              event: { select: { eventId: true, name: true, startDate: true } },
            },
          },
        },
        orderBy: { eventActivity: { event: { startDate: 'desc' } } },
        take: HEATMAP_MAX_LINES,
      }),
      this.prisma.activityTiles.count({ where }),
    ]);
    const activities: StatisticsHeatmapDto['activities'] = [];
    let characters = 0;
    for (const { track, eventActivity } of rows) {
      if (!track) continue;
      characters += track.length;
      if (characters > HEATMAP_MAX_CHARACTERS) break;
      const { sport, event } = eventActivity;
      activities.push({
        eventId: event.eventId,
        name: event.name,
        startDate: event.startDate.toISOString(),
        sport,
        track,
      });
    }
    return { activities: activities.reverse(), total, ...state };
  }
}
