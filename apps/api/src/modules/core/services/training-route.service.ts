import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { Prisma } from '@openathlete/database';
import {
  CompressedActivityStream,
  ROUTE_SPORTS,
  RouteCandidatesDto,
  RouteCandidatesQuery,
  RoutePoint,
  SPORT_TYPE,
  SetTrainingRouteDto,
  TrainingRouteDto,
  isRouteSport,
} from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { accessibleBy } from 'src/modules/auth/services/casl-prisma';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  activityToGpx,
  garminSourceLabel,
  gpxFileName,
} from '../helpers/activity-gpx';
import { uncompressActivityStream } from '../helpers/activity-stream';
import { routePointsOf } from '../helpers/training-route';

const PAGE = 20;

const ROUTE_SELECT = {
  name: true,
  distance: true,
  elevationGain: true,
  points: true,
  source: true,
  recordedAt: true,
} satisfies Prisma.TrainingRouteSelect;

type StoredRoute = Prisma.TrainingRouteGetPayload<{
  select: typeof ROUTE_SELECT;
}>;

const toDto = (route: StoredRoute): TrainingRouteDto => ({
  ...route,
  points: route.points as RoutePoint[],
});

/** Garmin's brand guidelines: its data names it as its source */
const sourceOf = (activity: {
  provider: string | null;
  deviceName: string | null;
}) =>
  activity.provider === 'GARMIN'
    ? garminSourceLabel(activity.deviceName)
    : null;

/** The route of a planned run, taken from the athlete's earlier runs */
@Injectable()
export class TrainingRouteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
  ) {}

  async get(user: AuthUser, eventId: number): Promise<TrainingRouteDto | null> {
    const ability = await this.abilities.getFor({ user });
    const event = await this.prisma.event.findFirst({
      where: {
        AND: [
          { eventId, type: 'TRAINING' },
          accessibleBy(ability, 'read').Event,
        ],
      },
      select: { training: { select: { route: { select: ROUTE_SELECT } } } },
    });
    if (!event) throw new NotFoundException('Training not found');
    return event.training?.route ? toDto(event.training.route) : null;
  }

  /**
   * The route as a GPX file, to follow it on a watch or in another app. It has
   * no point times: it is a way to run, not a recording.
   */
  async getGpx(user: AuthUser, eventId: number) {
    const route = await this.get(user, eventId);
    const file = route && { name: route.name, startDate: route.recordedAt };
    const content =
      file &&
      activityToGpx(
        { ...file, sport: SPORT_TYPE.RUNNING, source: route.source },
        {
          latlng: route.points.map(([lat, lon]) => [lat, lon]),
          // Not a number: the point is written without an altitude
          altitude: route.points.map(([, , altitude]) => altitude ?? NaN),
        },
      );
    if (!content) throw new NotFoundException('No route for this training');
    return { content, fileName: gpxFileName(file) };
  }

  /**
   * The runs with a GPS track of the athlete the session is planned for,
   * newest first.
   */
  async candidates(
    user: AuthUser,
    eventId: number,
    query: RouteCandidatesQuery,
  ): Promise<RouteCandidatesDto> {
    const { athleteId } = await this.editableRun(user, eventId);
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
              sport: query.sport ?? { in: [...ROUTE_SPORTS] },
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
              stream: { path: ['latlng', '0'], not: Prisma.AnyNull },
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

  /** Copies the way of an earlier run into the session, over any other */
  async set(
    user: AuthUser,
    eventId: number,
    { activityEventId }: SetTrainingRouteDto,
  ): Promise<TrainingRouteDto> {
    const { athleteId, eventTrainingId } = await this.editableRun(
      user,
      eventId,
    );
    const ability = await this.abilities.getFor({ user });
    const run = await this.prisma.event.findFirst({
      where: {
        AND: [
          // The athlete's own runs only, whoever plans: a coach must not put
          // where one athlete runs into another's calendar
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
            distance: true,
            elevationGain: true,
            stream: true,
            provider: true,
            deviceName: true,
          },
        },
      },
    });
    if (!run?.activity) throw new NotFoundException('Run not found');
    const { activity } = run;
    const points = activity.stream
      ? routePointsOf(
          uncompressActivityStream(
            activity.stream as unknown as CompressedActivityStream,
          ),
        )
      : null;
    if (!points) throw new BadRequestException('No GPS track for this run');

    const data = {
      name: run.name,
      recordedAt: run.startDate,
      distance: activity.distance,
      elevationGain: activity.elevationGain,
      points,
      source: sourceOf(activity),
    };
    const route = await this.prisma.trainingRoute.upsert({
      where: { eventTrainingId },
      create: { ...data, eventTrainingId },
      update: data,
      select: ROUTE_SELECT,
    });
    return toDto(route);
  }

  async remove(user: AuthUser, eventId: number): Promise<void> {
    const { eventTrainingId } = await this.editable(user, eventId);
    await this.prisma.trainingRoute.deleteMany({ where: { eventTrainingId } });
  }

  /** The planned session, when the user may change it */
  private async editable(user: AuthUser, eventId: number) {
    const ability = await this.abilities.getFor({ user });
    const event = await this.prisma.event.findFirst({
      where: {
        AND: [
          { eventId, type: 'TRAINING' },
          accessibleBy(ability, 'update').Event,
        ],
      },
      select: {
        athleteId: true,
        training: { select: { eventTrainingId: true, sport: true } },
      },
    });
    // A template has no athlete, so no runs to choose from
    if (!event?.training || !event.athleteId) {
      throw new NotFoundException('Training not found');
    }
    return { athleteId: event.athleteId, ...event.training };
  }

  private async editableRun(user: AuthUser, eventId: number) {
    const training = await this.editable(user, eventId);
    if (!isRouteSport(training.sport)) {
      throw new BadRequestException('A route needs a run');
    }
    return training;
  }
}
