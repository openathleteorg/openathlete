import { ZodValidationPipe } from 'nestjs-zod';

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import {
  type CreateCoachRouteFromRunDto,
  type CreatePlannedCoachRouteDto,
  Feature,
  type RenameCoachRouteDto,
  type RouteRunsQuery,
  type UploadCoachRouteDto,
  createCoachRouteFromRunDtoSchema,
  createPlannedCoachRouteDtoSchema,
  renameCoachRouteDtoSchema,
  routeRunsQuerySchema,
  uploadCoachRouteDtoSchema,
} from '@openathlete/shared';

import { RATE_LIMITS } from 'src/common/security/rate-limits';
import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { RequireFeature } from '../../subscription/decorators/require-feature.decorator';
import { FeatureAccessGuard } from '../../subscription/guards/feature-access.guard';
import { MAX_MANUAL_FIT_BYTES } from '../helpers/manual-fit-import';
import {
  CoachRouteService,
  type RouteGpxFile,
} from '../services/coach-route.service';

@ApiTags('Coach routes')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), UserTypeGuard)
@Controller('coach-route')
export class CoachRouteController {
  constructor(private readonly routes: CoachRouteService) {}

  @Get()
  @ApiOperation({
    summary: 'The routes the user keeps to plan with',
    description:
      'Theirs only, by name, without their points. Distances and elevation gains are in metres; `elevationGain` is null when the track has no altitude.',
  })
  @ApiResponse({ status: 200, description: 'The routes' })
  list(@JwtUser() user: AuthUser) {
    return this.routes.list(user);
  }

  @Get('runs')
  @UseGuards(FeatureAccessGuard)
  @RequireFeature(Feature.TRAINING_ROUTES)
  @ApiOperation({
    summary: 'Runs a route can be taken from',
    description:
      "The user's own, or with `athleteId` those of an athlete they can read, to plan a session that is not saved yet. Running and trail running activities with a GPS track, newest first, 20 at a time. `nextCursor` is the `cursor` of the next page, null on the last one.",
  })
  @ApiResponse({ status: 200, description: 'The runs' })
  @ApiResponse({ status: 400, description: 'A wrong filter' })
  listRuns(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(routeRunsQuerySchema))
    query: RouteRunsQuery,
  ) {
    return this.routes.listRuns(user, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One of these routes, with its points' })
  @ApiResponse({ status: 200, description: 'The route' })
  @ApiResponse({ status: 404, description: 'No such route' })
  get(@JwtUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.routes.get(user, id);
  }

  @Post('gpx')
  @UseGuards(FeatureAccessGuard)
  @RequireFeature(Feature.TRAINING_ROUTES)
  @Throttle(RATE_LIMITS.activityFile)
  @ApiOperation({
    summary: 'Keep the route of a GPX file',
    description:
      "Multipart `file` (one .gpx, up to 20 MB and 100,000 points) and an optional `name`, by default the file's own. The first track is kept, or else the first planned route; it needs no times. Only positions and altitudes are kept, simplified. Limited to 30 files a minute.",
  })
  @ApiResponse({ status: 201, description: 'Kept' })
  @ApiResponse({
    status: 400,
    description: 'GPX_INVALID (no track or route), or GPX_LIMIT',
  })
  @ApiResponse({
    status: 409,
    description: 'COACH_ROUTE_LIMIT: 500 routes already',
  })
  @ApiResponse({ status: 413, description: 'File too large' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_MANUAL_FIT_BYTES, files: 1, fields: 1, parts: 3 },
    }),
  )
  upload(
    @JwtUser() user: AuthUser,
    @UploadedFile() file: RouteGpxFile | undefined,
    @Body(new ZodValidationPipe(uploadCoachRouteDtoSchema))
    dto: UploadCoachRouteDto,
  ) {
    return this.routes.upload(user, file, dto);
  }

  @Post('run')
  @UseGuards(FeatureAccessGuard)
  @RequireFeature(Feature.TRAINING_ROUTES)
  @ApiOperation({
    summary: "Keep the route of one of the user's own runs",
    description:
      "Never an athlete's run, even for their coach. Without the day it was run.",
  })
  @ApiResponse({ status: 201, description: 'Kept' })
  @ApiResponse({ status: 400, description: 'No GPS track' })
  @ApiResponse({ status: 404, description: 'No such run of theirs' })
  @ApiResponse({
    status: 409,
    description: 'COACH_ROUTE_LIMIT: 500 routes already',
  })
  createFromRun(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(createCoachRouteFromRunDtoSchema))
    dto: CreateCoachRouteFromRunDto,
  ) {
    return this.routes.createFromRun(user, dto);
  }

  @Post('planned')
  @Throttle(RATE_LIMITS.activityFile)
  @UseGuards(FeatureAccessGuard)
  @RequireFeature(Feature.TRAINING_ROUTES)
  @ApiOperation({
    summary: 'Keep a route planned on the map',
    description:
      "The points of a route from `POST /route-plan`, up to 20,000. They are simplified; distance and elevation gain are worked out from them. `basedOn` names the route it is a changed copy of: the one of a session, for its athlete or a coach who has it among their own, or one of the user's own. Limited to 30 a minute.",
  })
  @ApiResponse({ status: 201, description: 'Kept' })
  @ApiResponse({ status: 404, description: 'No such route to change' })
  @ApiResponse({ status: 400, description: 'ROUTE_INVALID: it goes nowhere' })
  @ApiResponse({
    status: 409,
    description: 'COACH_ROUTE_LIMIT: 500 routes already',
  })
  createPlanned(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(createPlannedCoachRouteDtoSchema))
    dto: CreatePlannedCoachRouteDto,
  ) {
    return this.routes.createPlanned(user, dto);
  }

  @Patch(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Rename one of these routes' })
  @ApiResponse({ status: 204, description: 'Renamed' })
  @ApiResponse({ status: 404, description: 'No such route' })
  rename(
    @JwtUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodValidationPipe(renameCoachRouteDtoSchema))
    dto: RenameCoachRouteDto,
  ): Promise<void> {
    return this.routes.rename(user, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Delete one of these routes',
    description: 'Sessions planned with it keep their copy.',
  })
  @ApiResponse({ status: 204, description: 'Deleted' })
  @ApiResponse({ status: 404, description: 'No such route' })
  remove(
    @JwtUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<void> {
    return this.routes.remove(user, id);
  }
}
