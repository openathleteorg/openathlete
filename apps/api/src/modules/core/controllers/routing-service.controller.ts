import { ZodValidationPipe } from 'nestjs-zod';

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Post,
  Put,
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
  type SaveRoutingKeyDto,
  saveRoutingKeyDtoSchema,
} from '@openathlete/shared';

import { RATE_LIMITS } from 'src/common/security/rate-limits';
import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { RequireFeature } from '../../subscription/decorators/require-feature.decorator';
import { FeatureAccessGuard } from '../../subscription/guards/feature-access.guard';
import { RoutingServiceService } from '../services/routing-service.service';

@ApiTags('Routing service')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), UserTypeGuard)
@Controller('routing-service')
export class RoutingServiceController {
  constructor(private readonly routing: RoutingServiceService) {}

  @Get()
  @ApiOperation({
    summary: 'Whether the user can plan routes, and what is left on their key',
    description:
      'The last known numbers, without asking openrouteservice. Never includes the key.',
  })
  @ApiResponse({ status: 200, description: 'The connection' })
  status(@JwtUser() user: AuthUser) {
    return this.routing.status(user.userId);
  }

  @Put()
  @Throttle(RATE_LIMITS.routingCheck)
  @UseGuards(FeatureAccessGuard)
  @RequireFeature(Feature.TRAINING_ROUTES)
  @ApiOperation({
    summary: "Check and save the user's own openrouteservice key",
    description: 'Replaces the previous one. Costs one request of each limit.',
  })
  @ApiResponse({ status: 200, description: 'The connection' })
  @ApiResponse({ status: 400, description: 'ROUTING_KEY_REJECTED' })
  @ApiResponse({ status: 503, description: 'ROUTING_SERVICE_UNAVAILABLE' })
  save(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(saveRoutingKeyDtoSchema))
    body: SaveRoutingKeyDto,
  ) {
    return this.routing.save(user.userId, body.apiKey);
  }

  @Post('refresh')
  @HttpCode(200)
  @Throttle(RATE_LIMITS.routingCheck)
  @UseGuards(FeatureAccessGuard)
  @RequireFeature(Feature.TRAINING_ROUTES)
  @ApiOperation({
    summary: 'Ask openrouteservice what is left on the key',
    description: 'Costs one request of each limit.',
  })
  @ApiResponse({ status: 200, description: 'The connection' })
  @ApiResponse({ status: 503, description: 'ROUTING_SERVICE_UNAVAILABLE' })
  refresh(@JwtUser() user: AuthUser) {
    return this.routing.refresh(user.userId);
  }

  @Delete()
  @ApiOperation({ summary: 'Delete the saved key' })
  @ApiResponse({ status: 200, description: 'The connection' })
  remove(@JwtUser() user: AuthUser) {
    return this.routing.remove(user.userId);
  }
}
