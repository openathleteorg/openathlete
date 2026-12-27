import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { Prisma } from '@openathlete/database';
import {
  COACH_ROUTE_NAME_MAX_LENGTH,
  CoachRouteDetailsDto,
  CoachRouteDto,
  CreateCoachRouteFromRunDto,
  CreatePlannedCoachRouteDto,
  MAX_COACH_ROUTES,
  ROUTE_PLAN_CREDIT,
  RenameCoachRouteDto,
  RouteBasis,
  RouteCandidatesDto,
  RoutePoint,
  RouteRunsQuery,
  UploadCoachRouteDto,
} from '@openathlete/shared';

import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { climb, routeLength } from '../helpers/planned-route';
import { prepareRouteGpx } from '../helpers/route-gpx-import';
import { routePointsOf } from '../helpers/training-route';
import { RouteRunService } from './route-run.service';
import { TrainingRouteService } from './training-route.service';

export interface RouteGpxFile {
  originalname: string;
  buffer: Buffer;
}

const LIST_SELECT = {
  coachRouteId: true,
  name: true,
  distance: true,
  elevationGain: true,
  source: true,
  createdAt: true,
} satisfies Prisma.CoachRouteSelect;

/**
 * The routes someone keeps to plan with, coach or not; theirs only. They come
 * from a file, from the planner or from their own runs, never from an athlete they coach: a route
 * that left its athlete could be planned for everyone else.
 */
@Injectable()
export class CoachRouteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly runs: RouteRunService,
    private readonly sessions: TrainingRouteService,
  ) {}

  list(user: AuthUser): Promise<CoachRouteDto[]> {
    return this.prisma.coachRoute.findMany({
      where: { userId: user.userId },
      select: LIST_SELECT,
      orderBy: [{ name: 'asc' }, { coachRouteId: 'asc' }],
    });
  }

  async get(user: AuthUser, id: number): Promise<CoachRouteDetailsDto> {
    const route = await this.prisma.coachRoute.findFirst({
      where: { coachRouteId: id, userId: user.userId },
      select: { ...LIST_SELECT, points: true },
    });
    if (!route) throw new NotFoundException('Route not found');
    return { ...route, points: route.points as RoutePoint[] };
  }

  async upload(
    user: AuthUser,
    file: RouteGpxFile | undefined,
    dto: UploadCoachRouteDto,
  ): Promise<CoachRouteDto> {
    if (!file?.buffer.length) throw new BadRequestException('GPX_INVALID');
    const route = prepareRouteGpx(file.buffer);
    // Multer reads the header as latin1; browsers write UTF-8
    const fileName = Buffer.from(file.originalname, 'latin1').toString('utf8');
    return this.create(user, {
      ...route,
      source: null,
      name:
        dto.name ??
        route.name ??
        (fileName.replace(/\.gpx$/i, '').trim() || 'GPX'),
    });
  }

  /**
   * The user's own runs, or those of an athlete whose session is not saved
   * yet. Empty for an athlete whose activities the user cannot read.
   */
  async listRuns(
    user: AuthUser,
    { athleteId = user.athlete?.athleteId, ...query }: RouteRunsQuery,
  ): Promise<RouteCandidatesDto> {
    if (!athleteId) return { runs: [], nextCursor: null };
    return this.runs.list(user, athleteId, query);
  }

  async createFromRun(
    user: AuthUser,
    { activityEventId }: CreateCoachRouteFromRunDto,
  ): Promise<CoachRouteDto> {
    if (!user.athlete) throw new NotFoundException('Run not found');
    // When it was run is not kept: a coach's athletes will see this route
    const { name, distance, elevationGain, points, source } =
      await this.runs.route(user, user.athlete.athleteId, activityEventId);
    return this.create(user, { name, distance, elevationGain, points, source });
  }

  async createPlanned(
    user: AuthUser,
    { name, points, basedOn }: CreatePlannedCoachRouteDto,
  ): Promise<CoachRouteDto> {
    const simplified = routePointsOf({
      latlng: points.map(([lat, lon]) => [lat, lon]),
      altitude: points.map(([, , altitude]) => altitude ?? NaN),
    });
    if (!simplified) throw new BadRequestException('ROUTE_INVALID');
    const original = basedOn && (await this.original(user, basedOn));
    return this.create(user, {
      name,
      // From all points, as the planner showed them
      distance: Math.round(routeLength(points)),
      elevationGain: climb(points),
      points: simplified,
      // Whoever has to be named for the original still does
      source:
        original && original !== ROUTE_PLAN_CREDIT
          ? original.includes(ROUTE_PLAN_CREDIT)
            ? original
            : `${original} · ${ROUTE_PLAN_CREDIT}`
          : ROUTE_PLAN_CREDIT,
    });
  }

  /** The source of a route the user may change a copy of */
  private async original(
    user: AuthUser,
    basis: RouteBasis,
  ): Promise<string | null> {
    if ('coachRouteId' in basis) {
      return (await this.get(user, basis.coachRouteId)).source;
    }
    const route = await this.sessions.get(user, basis.eventId);
    if (!route?.editable) throw new NotFoundException('Route not found');
    return route.source;
  }

  async rename(
    user: AuthUser,
    id: number,
    { name }: RenameCoachRouteDto,
  ): Promise<void> {
    const { count } = await this.prisma.coachRoute.updateMany({
      where: { coachRouteId: id, userId: user.userId },
      data: { name },
    });
    if (count === 0) throw new NotFoundException('Route not found');
  }

  /** Sessions hold copies: they keep their route */
  async remove(user: AuthUser, id: number): Promise<void> {
    const { count } = await this.prisma.coachRoute.deleteMany({
      where: { coachRouteId: id, userId: user.userId },
    });
    if (count === 0) throw new NotFoundException('Route not found');
  }

  private async create(
    { userId }: AuthUser,
    route: Omit<Prisma.CoachRouteUncheckedCreateInput, 'userId'>,
  ): Promise<CoachRouteDto> {
    if (
      (await this.prisma.coachRoute.count({ where: { userId } })) >=
      MAX_COACH_ROUTES
    ) {
      throw new ConflictException('COACH_ROUTE_LIMIT');
    }
    return this.prisma.coachRoute.create({
      data: {
        ...route,
        name: route.name.slice(0, COACH_ROUTE_NAME_MAX_LENGTH).trim(),
        userId,
      },
      select: LIST_SELECT,
    });
  }
}
