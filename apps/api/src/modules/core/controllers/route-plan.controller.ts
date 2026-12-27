import { ZodValidationPipe } from 'nestjs-zod';

import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import {
  Feature,
  type PlanRouteDto,
  type SearchPlacesQuery,
  type SnapPointDto,
  planRouteDtoSchema,
  searchPlacesQuerySchema,
  snapPointDtoSchema,
} from '@openathlete/shared';

import { RATE_LIMITS } from 'src/common/security/rate-limits';
import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { RequireFeature } from '../../subscription/decorators/require-feature.decorator';
import { FeatureAccessGuard } from '../../subscription/guards/feature-access.guard';
import { RoutePlanService } from '../services/route-plan.service';

@ApiTags('Route planning')
@ApiBearerAuth()
@ApiResponse({
  status: 403,
  description: 'ROUTING_KEY_REQUIRED or FEATURE_LOCKED',
})
@ApiResponse({
  status: 429,
  description: 'ROUTING_DAY_USED_UP or ROUTING_TOO_FAST',
})
@ApiResponse({ status: 503, description: 'ROUTING_SERVICE_UNAVAILABLE' })
@UseGuards(AuthGuard('jwt'), UserTypeGuard, FeatureAccessGuard)
@RequireFeature(Feature.TRAINING_ROUTES)
@Controller('route-plan')
export class RoutePlanController {
  constructor(private readonly plans: RoutePlanService) {}

  @Post()
  @HttpCode(200)
  @Throttle(RATE_LIMITS.routePlan)
  @ApiOperation({
    summary: 'Plan a route to run',
    description:
      "On the user's own openrouteservice key. A single point with a `distance` in metres suggests three loops; ten are compared, at ten requests, when surfaces or climbs are asked for. Several points give the way through them in their order. With `kept`, the parts given stay as they are and only those between are planned, at a request each. Nothing is kept: see `POST /coach-route/planned`.",
  })
  @ApiResponse({ status: 200, description: 'The routes, best match first' })
  @ApiResponse({ status: 422, description: 'ROUTING_NO_WAY' })
  plan(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(planRouteDtoSchema)) body: PlanRouteDto,
  ) {
    return this.plans.plan(user.userId, body);
  }

  @Post('snap')
  @HttpCode(200)
  @Throttle(RATE_LIMITS.routePoint)
  @ApiOperation({ summary: 'The nearest way to a point, within 300 m' })
  @ApiResponse({ status: 200, description: '`point` is null without one' })
  snap(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(snapPointDtoSchema)) body: SnapPointDto,
  ) {
    return this.plans.snap(user.userId, body);
  }

  @Get('places')
  @Throttle(RATE_LIMITS.routePoint)
  @ApiOperation({ summary: 'Up to five places for an address or a name' })
  @ApiResponse({ status: 200, description: 'Best match first' })
  places(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(searchPlacesQuerySchema))
    query: SearchPlacesQuery,
  ) {
    return this.plans.places(user.userId, query);
  }
}
