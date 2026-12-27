import { Response } from 'express';
import { ZodValidationPipe } from 'nestjs-zod';

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import {
  Feature,
  type RouteCandidatesQuery,
  type SetTrainingRouteDto,
  routeCandidatesQuerySchema,
  setTrainingRouteDtoSchema,
} from '@openathlete/shared';

import { RATE_LIMITS } from 'src/common/security/rate-limits';
import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { RequireFeature } from '../../subscription/decorators/require-feature.decorator';
import { FeatureAccessGuard } from '../../subscription/guards/feature-access.guard';
import { TrainingRouteService } from '../services/training-route.service';

@ApiTags('Training route')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), UserTypeGuard)
@Controller('event/:eventId/route')
export class TrainingRouteController {
  constructor(private readonly routes: TrainingRouteService) {}

  @Get()
  @ApiOperation({ summary: 'The route planned for a training' })
  @ApiResponse({
    status: 200,
    description: '`route`, null when the training has none',
  })
  @ApiResponse({ status: 404, description: 'No such training to read' })
  async get(
    @JwtUser() user: AuthUser,
    @Param('eventId', ParseIntPipe) eventId: number,
  ) {
    return { route: await this.routes.get(user, eventId) };
  }

  @Post('surfaces')
  @HttpCode(200)
  @Throttle(RATE_LIMITS.routePoint)
  @UseGuards(FeatureAccessGuard)
  @RequireFeature(Feature.TRAINING_ROUTES)
  @ApiOperation({
    summary: 'What the route planned for a training runs on',
    description:
      "Percent of the way on each kind of ground, most first. The first time it is looked up with openrouteservice, at one request on the caller's own key, and then kept with the route. Empty when the service does not know the way.",
  })
  @ApiResponse({ status: 200, description: '`surfaces`' })
  @ApiResponse({ status: 403, description: 'ROUTING_KEY_REQUIRED' })
  @ApiResponse({
    status: 404,
    description: 'No such training to read, or it has no route',
  })
  @ApiResponse({
    status: 429,
    description: 'ROUTING_DAY_USED_UP or ROUTING_TOO_FAST',
  })
  @ApiResponse({ status: 503, description: 'ROUTING_SERVICE_UNAVAILABLE' })
  async surfaces(
    @JwtUser() user: AuthUser,
    @Param('eventId', ParseIntPipe) eventId: number,
  ) {
    return { surfaces: await this.routes.surfaces(user, eventId) };
  }

  @Get('gpx')
  @Throttle(RATE_LIMITS.activityFile)
  @ApiOperation({
    summary: 'Download the route planned for a training as GPX',
    description:
      'The route as a GPX 1.1 track, to import it as a course in Garmin Connect or open it in another app. Points have their altitude when known, and no time. A route taken from a Garmin recording names it as its source (`<src>`). Limited to 30 files a minute.',
  })
  @ApiProduces('application/gpx+xml')
  @ApiResponse({
    status: 200,
    description: 'The GPX file, as an attachment',
    content: {
      'application/gpx+xml': { schema: { type: 'string', format: 'binary' } },
    },
  })
  @ApiResponse({
    status: 404,
    description: 'No such training to read, or it has no route',
  })
  @ApiResponse({ status: 429, description: 'Too many files requested' })
  async getGpx(
    @JwtUser() user: AuthUser,
    @Param('eventId', ParseIntPipe) eventId: number,
    @Res() res: Response,
  ) {
    const file = await this.routes.getGpx(user, eventId);
    res.setHeader('Content-Type', 'application/gpx+xml; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.fileName}"`,
    );
    // Private data: never from a shared cache
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(file.content);
  }

  @Get('candidates')
  @UseGuards(FeatureAccessGuard)
  @RequireFeature(Feature.TRAINING_ROUTES)
  @ApiOperation({
    summary: 'Earlier runs a planned run can take its route from',
    description:
      "The athlete's running and trail running activities with a GPS track, newest first, 20 at a time. Distances and elevation gains are in metres. `nextCursor` is the `cursor` of the next page, null on the last one.",
  })
  @ApiResponse({ status: 200, description: 'The runs' })
  @ApiResponse({ status: 400, description: 'Not a run, or a wrong filter' })
  @ApiResponse({ status: 404, description: 'No such training to change' })
  candidates(
    @JwtUser() user: AuthUser,
    @Param('eventId', ParseIntPipe) eventId: number,
    @Query(new ZodValidationPipe(routeCandidatesQuerySchema))
    query: RouteCandidatesQuery,
  ) {
    return this.routes.candidates(user, eventId, query);
  }

  @Put()
  @UseGuards(FeatureAccessGuard)
  @RequireFeature(Feature.TRAINING_ROUTES)
  @ApiOperation({
    summary: 'Plan a route for a training',
    description:
      "`activityEventId`: copies the way of one of the athlete's own runs, simplified and without times or heart rate. `coachRouteId`: copies one of the caller's own routes. Either takes the place of any route already planned, and stays when the run or the kept route is deleted.",
  })
  @ApiResponse({ status: 200, description: '`route`, as planned' })
  @ApiResponse({ status: 400, description: 'Not a run, or no GPS track' })
  @ApiResponse({ status: 404, description: 'No such training, run or route' })
  async set(
    @JwtUser() user: AuthUser,
    @Param('eventId', ParseIntPipe) eventId: number,
    @Body(new ZodValidationPipe(setTrainingRouteDtoSchema))
    dto: SetTrainingRouteDto,
  ) {
    return { route: await this.routes.set(user, eventId, dto) };
  }

  @Delete()
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove the route planned for a training' })
  @ApiResponse({ status: 204, description: 'Removed, or there was none' })
  @ApiResponse({ status: 404, description: 'No such training to change' })
  async remove(
    @JwtUser() user: AuthUser,
    @Param('eventId', ParseIntPipe) eventId: number,
  ): Promise<void> {
    await this.routes.remove(user, eventId);
  }
}
