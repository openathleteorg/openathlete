import { subject } from '@casl/ability';

import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { Prisma, SportType } from '@openathlete/database';
import {
  GetStatisticsSectionQueryDto,
  SPORT_GROUPS,
  SPORT_TYPE,
  StatisticsTilesDto,
  largestCluster,
  largestSquare,
} from '@openathlete/shared';

import { validTimeZone } from 'src/common/utils/time-zone';
import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

/**
 * A virtual outing has a position, on a course nobody was on: it visits no
 * tile.
 */
const VIRTUAL_SPORTS: SPORT_TYPE[] = [
  SPORT_TYPE.VIRTUAL_RIDE,
  SPORT_TYPE.VIRTUAL_RUN,
  SPORT_TYPE.VIRTUAL_ROW,
];

/** The tile explorer: the map tiles an athlete's recordings went through. */
@Injectable()
export class TileExplorerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
  ) {}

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
        notIn: VIRTUAL_SPORTS as SportType[],
        ...(sports.length ? { in: sports as SportType[] } : {}),
      },
    };
    const [rows, pending] = await Promise.all([
      this.prisma.activityTiles.findMany({
        where: {
          tiles: { isEmpty: false },
          eventActivity: { ...activity, event: { athleteId } },
        },
        select: {
          tiles: true,
          eventActivity: { select: { event: { select: { startDate: true } } } },
        },
      }),
      this.prisma.eventActivity.count({
        where: {
          ...activity,
          event: { athleteId },
          stream: { not: Prisma.DbNull },
          tiles: { is: null },
        },
      }),
    ]);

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
      pending,
    };
  }
}
