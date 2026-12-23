import {
  BadRequestException,
  Controller,
  Get,
  ParseIntPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import { Feature, type SleepNightResponse } from '@openathlete/shared';

import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { RequireFeature } from '../../subscription/decorators/require-feature.decorator';
import { FeatureAccessGuard } from '../../subscription/guards/feature-access.guard';
import { SleepNightService } from '../services/sleep-night.service';

@ApiTags('Metric')
@RequireFeature(Feature.SLEEP_NIGHTS)
@Controller('sleep-night')
export class SleepNightController {
  constructor(private readonly sleepNights: SleepNightService) {}

  @UseGuards(AuthGuard('jwt'), UserTypeGuard, FeatureAccessGuard)
  @ApiBearerAuth()
  @Get()
  @ApiOperation({
    summary: 'One night of sleep with its heart rate curve',
    description:
      "The night of `date` (the local day of waking up), or the latest night without a date: heart rate through the night, sleep stages and HRV when the device sends them, the lowest heart rate and when, and the dates of the nights before and after. If no athleteId is provided, uses the authenticated user's athlete; a coach reads the athletes they follow.",
  })
  @ApiQuery({ name: 'athleteId', type: Number, required: false })
  @ApiQuery({
    name: 'date',
    type: String,
    required: false,
    example: '2026-12-18',
  })
  @ApiResponse({ status: 200, description: 'The night, or null' })
  @ApiResponse({ status: 403, description: 'No read access to this athlete' })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getNight(
    @JwtUser() user: AuthUser,
    @Query('athleteId', new ParseIntPipe({ optional: true }))
    athleteId?: number,
    @Query('date') date?: string,
  ): Promise<SleepNightResponse> {
    if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new BadRequestException('Invalid date');
    }
    return this.sleepNights.getNight(user, athleteId, date);
  }
}
