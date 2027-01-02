import { ZodValidationPipe } from 'nestjs-zod';

import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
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
  GarminPersonalSync,
  garminPersonalMetricsSyncSchema,
} from '@openathlete/shared';

import { RATE_LIMITS } from '../../../common/security/rate-limits';
import { JwtUser } from '../../auth';
import { AuthUser } from '../../auth/decorators/user.decorator';
import { GarminPersonalEnabledGuard } from './garmin-personal-controller';
import { GarminPersonalMetricsService } from './garmin-personal-metrics-service';

@ApiTags('Provider')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), GarminPersonalEnabledGuard)
@Controller('provider/garmin-personal/metrics')
export class GarminPersonalMetricsController {
  constructor(private readonly metrics: GarminPersonalMetricsService) {}

  @Get()
  @ApiOperation({
    summary:
      'Get the latest daily wellness import and its tasks, without credentials or raw responses',
  })
  @ApiResponse({ status: 200, description: 'Sanitized daily import status' })
  status(@JwtUser() user: AuthUser) {
    return this.metrics.status(user.userId);
  }

  @Post('sync')
  @HttpCode(202)
  @Throttle(RATE_LIMITS.providerSync)
  @ApiOperation({
    summary:
      'Queue daily wellness for each Garmin calendar day in an inclusive range of up to 28 days',
  })
  @ApiResponse({
    status: 202,
    description: 'queued is false when a wellness batch is already active',
  })
  sync(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(garminPersonalMetricsSyncSchema))
    body: GarminPersonalSync,
  ) {
    return this.metrics.enqueue(user.userId, body);
  }
}
