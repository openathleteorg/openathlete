import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { Prisma } from '@openathlete/database';
import {
  RouteCandidatesDto,
  RouteCandidatesQuery,
  RoutePoint,
  SetTrainingRouteDto,
  TrainingRouteDto,
  isRouteSport,
} from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { accessibleBy } from 'src/modules/auth/services/casl-prisma';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { activityToGpx, gpxFileName } from '../helpers/activity-gpx';
import { RouteRunService } from './route-run.service';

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

/** The route of a planned run, ride or ski session */
@Injectable()
export class TrainingRouteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
    private readonly runs: RouteRunService,
  ) {}

  async get(user: AuthUser, eventId: number): Promise<TrainingRouteDto | null> {
    return (await this.planned(user, eventId)).route;
  }

  /** The route of a session the user can read, and the session's sport */
  private async planned(user: AuthUser, eventId: number) {
    const ability = await this.abilities.getFor({ user });
    const event = await this.prisma.event.findFirst({
      where: {
        AND: [
          { eventId, type: 'TRAINING' },
          accessibleBy(ability, 'read').Event,
        ],
      },
      select: {
        training: { select: { sport: true, route: { select: ROUTE_SELECT } } },
      },
    });
    if (!event?.training) throw new NotFoundException('Training not found');
    const { sport, route } = event.training;
    return { sport, route: route && toDto(route) };
  }

  /**
   * The route as a GPX file, to follow it on a watch or in another app. It has
   * no point times: it is a way to go, not a recording.
   */
  async getGpx(user: AuthUser, eventId: number) {
    const { sport, route } = await this.planned(user, eventId);
    const file = route && {
      name: route.name,
      // A kept route has no day of its own: that of the file
      startDate: route.recordedAt ?? new Date(),
    };
    const content =
      file &&
      activityToGpx(
        { ...file, sport, source: route.source },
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
   * The activities with a GPS track of the athlete the session is planned for,
   * newest first.
   */
  async candidates(
    user: AuthUser,
    eventId: number,
    query: RouteCandidatesQuery,
  ): Promise<RouteCandidatesDto> {
    const { athleteId } = await this.editableWithRoute(user, eventId);
    return this.runs.list(user, athleteId, query);
  }

  /**
   * Copies a way into the session, over any other: that of one of the
   * athlete's own activities, whoever plans, or one of the planner's own routes.
   */
  async set(
    user: AuthUser,
    eventId: number,
    dto: SetTrainingRouteDto,
  ): Promise<TrainingRouteDto> {
    const { athleteId, eventTrainingId } = await this.editableWithRoute(
      user,
      eventId,
    );
    const data =
      'coachRouteId' in dto
        ? await this.coachRoute(user, dto.coachRouteId)
        : await this.activityRoute(user, athleteId, dto.activityEventId);
    const route = await this.prisma.trainingRoute.upsert({
      where: { eventTrainingId },
      create: { ...data, eventTrainingId },
      update: data,
      select: ROUTE_SELECT,
    });
    return toDto(route);
  }

  /** The session has a sport of its own, whatever the route was taken from */
  private async activityRoute(
    user: AuthUser,
    athleteId: number,
    activityEventId: number,
  ) {
    const { sport: _, ...route } = await this.runs.route(
      user,
      athleteId,
      activityEventId,
    );
    return route;
  }

  /** One of the routes the user keeps, never someone else's */
  private async coachRoute(user: AuthUser, coachRouteId: number) {
    const route = await this.prisma.coachRoute.findFirst({
      where: { coachRouteId, userId: user.userId },
      select: {
        name: true,
        distance: true,
        elevationGain: true,
        points: true,
        source: true,
      },
    });
    if (!route) throw new NotFoundException('Route not found');
    return {
      ...route,
      points: route.points as Prisma.InputJsonValue,
      recordedAt: null,
    };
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
    // A template has no athlete, so no activities to choose from
    if (!event?.training || !event.athleteId) {
      throw new NotFoundException('Training not found');
    }
    return { athleteId: event.athleteId, ...event.training };
  }

  private async editableWithRoute(user: AuthUser, eventId: number) {
    const training = await this.editable(user, eventId);
    if (!isRouteSport(training.sport)) {
      throw new BadRequestException(
        'A route needs a run, a ride or a ski session',
      );
    }
    return training;
  }
}
