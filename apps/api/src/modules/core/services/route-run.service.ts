import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { Prisma } from '@openathlete/database';
import {
  ROUTE_SPORTS,
  ROUTE_SPORT_GROUPS,
  RouteCandidatesDto,
  RouteCandidatesQuery,
  SPORT_TYPE,
} from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { accessibleBy } from 'src/modules/auth/services/casl-prisma';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { garminSourceLabel } from '../helpers/activity-gpx';
import { STREAM_SELECT, readStream } from '../helpers/stored-stream';
import { routePointsOf } from '../helpers/training-route';

const PAGE = 20;

/** Garmin's brand guidelines: its data names it as its source */
const sourceOf = (activity: {
  provider: string | null;
  deviceName: string | null;
}) =>
  activity.provider === 'GARMIN'
    ? garminSourceLabel(activity.deviceName)
    : null;

/** The runs, rides and ski sessions of one athlete a route can be taken from */
@Injectable()
export class RouteRunService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
  ) {}

  /** Those with a GPS track, newest first */
  async list(
    user: AuthUser,
    athleteId: number,
    query: RouteCandidatesQuery,
  ): Promise<RouteCandidatesDto> {
    const ability = await this.abilities.getFor({ user });
    const events = await this.prisma.event.findMany({
      where: {
        AND: [
          accessibleBy(ability, 'read').Event,
          {
            athleteId,
            type: 'ACTIVITY',
            ...(query.name && {
              name: { contains: query.name, mode: 'insensitive' },
            }),
            ...(query.since && { startDate: { gte: query.since } }),
            activity: {
              sport: query.sport ?? {
                in: [
                  ...(query.group
                    ? ROUTE_SPORT_GROUPS[query.group]
                    : ROUTE_SPORTS),
                ],
              },
              distance: {
                // A recording that went nowhere is no route
                gt: 0,
                gte: query.minDistance,
                lte: query.maxDistance,
              },
              elevationGain: {
                gte: query.minElevationGain,
                lte: query.maxElevationGain,
              },
              // Imports store positions only when there is a valid one
              OR: [
                { stream: { path: ['latlng', '0'], not: Prisma.AnyNull } },
                {
                  stream: { equals: Prisma.DbNull },
                  storedStream: { is: { channels: { has: 'latlng' } } },
                },
              ],
            },
          },
        ],
      },
      select: {
        eventId: true,
        name: true,
        startDate: true,
        activity: {
          select: {
            sport: true,
            distance: true,
            elevationGain: true,
            provider: true,
            deviceName: true,
          },
        },
      },
      orderBy: [{ startDate: 'desc' }, { eventId: 'desc' }],
      take: PAGE + 1,
      ...(query.cursor && { skip: 1, cursor: { eventId: query.cursor } }),
    });

    const page = events.slice(0, PAGE);
    return {
      runs: page.flatMap(({ activity, ...event }) =>
        activity
          ? [
              {
                ...event,
                sport: activity.sport as SPORT_TYPE,
                distance: activity.distance,
                elevationGain: activity.elevationGain,
                source: sourceOf(activity),
              },
            ]
          : [],
      ),
      nextCursor: events.length > PAGE ? page[page.length - 1].eventId : null,
    };
  }

  /** The way of one activity, never of another athlete's: where people go is theirs */
  async route(user: AuthUser, athleteId: number, activityEventId: number) {
    const ability = await this.abilities.getFor({ user });
    const run = await this.prisma.event.findFirst({
      where: {
        AND: [
          { eventId: activityEventId, athleteId },
          { activity: { sport: { in: [...ROUTE_SPORTS] } } },
          accessibleBy(ability, 'read').Event,
        ],
      },
      select: {
        name: true,
        startDate: true,
        activity: {
          select: {
            sport: true,
            distance: true,
            elevationGain: true,
            ...STREAM_SELECT,
            provider: true,
            deviceName: true,
          },
        },
      },
    });
    if (!run?.activity) throw new NotFoundException('Activity not found');
    const { activity } = run;
    const stream = await readStream(activity);
    const points = stream ? routePointsOf(stream) : null;
    if (!points)
      throw new BadRequestException('No GPS track for this activity');
    return {
      name: run.name,
      sport: activity.sport,
      recordedAt: run.startDate,
      distance: activity.distance,
      elevationGain: activity.elevationGain,
      points,
      source: sourceOf(activity),
    };
  }
}
