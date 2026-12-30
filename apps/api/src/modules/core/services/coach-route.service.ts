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
  MAX_COACH_ROUTES,
  RouteCandidatesDto,
  RoutePoint,
  RouteRunsQuery,
  RouteSport,
  UpdateCoachRouteDto,
  UploadCoachRouteDto,
} from '@openathlete/shared';

import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { prepareRouteGpx } from '../helpers/route-gpx-import';
import { RouteRunService } from './route-run.service';

export interface RouteGpxFile {
  originalname: string;
  buffer: Buffer;
}

const LIST_SELECT = {
  coachRouteId: true,
  name: true,
  sport: true,
  distance: true,
  elevationGain: true,
  source: true,
  createdAt: true,
} satisfies Prisma.CoachRouteSelect;

type StoredRoute = Prisma.CoachRouteGetPayload<{ select: typeof LIST_SELECT }>;

/** Only sports with routes are ever stored */
const toDto = (route: StoredRoute): CoachRouteDto => ({
  ...route,
  sport: route.sport as RouteSport | null,
});

/**
 * The routes someone keeps to plan with, coach or not; theirs only. They come
 * from a file or from their own activities, never from an athlete they coach: a route
 * that left its athlete could be planned for everyone else.
 */
@Injectable()
export class CoachRouteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly runs: RouteRunService,
  ) {}

  async list(user: AuthUser): Promise<CoachRouteDto[]> {
    const routes = await this.prisma.coachRoute.findMany({
      where: { userId: user.userId },
      select: LIST_SELECT,
      orderBy: [{ name: 'asc' }, { coachRouteId: 'asc' }],
    });
    return routes.map(toDto);
  }

  async get(user: AuthUser, id: number): Promise<CoachRouteDetailsDto> {
    const route = await this.prisma.coachRoute.findFirst({
      where: { coachRouteId: id, userId: user.userId },
      select: { ...LIST_SELECT, points: true },
    });
    if (!route) throw new NotFoundException('Route not found');
    return { ...toDto(route), points: route.points as RoutePoint[] };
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
      sport: dto.sport ?? route.sport,
      source: null,
      name:
        dto.name ??
        route.name ??
        (fileName.replace(/\.gpx$/i, '').trim() || 'GPX'),
    });
  }

  /**
   * The user's own activities, or those of an athlete whose session is not saved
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
    if (!user.athlete) throw new NotFoundException('Activity not found');
    // When it was recorded is not kept: a coach's athletes will see this route
    const { recordedAt: _, ...route } = await this.runs.route(
      user,
      user.athlete.athleteId,
      activityEventId,
    );
    return this.create(user, route);
  }

  async update(
    user: AuthUser,
    id: number,
    { name, sport }: UpdateCoachRouteDto,
  ): Promise<void> {
    const { count } = await this.prisma.coachRoute.updateMany({
      where: { coachRouteId: id, userId: user.userId },
      data: { name, sport },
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
    const created = await this.prisma.coachRoute.create({
      data: {
        ...route,
        name: route.name.slice(0, COACH_ROUTE_NAME_MAX_LENGTH).trim(),
        userId,
      },
      select: LIST_SELECT,
    });
    return toDto(created);
  }
}
