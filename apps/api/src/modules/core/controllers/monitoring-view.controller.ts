import { ZodValidationPipe } from 'nestjs-zod';

import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import {
  MonitoringViewDto,
  MonitoringViewQuery,
  monitoringViewQuerySchema,
} from '@openathlete/shared';

import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { MonitoringViewService } from '../services/monitoring-view.service';

@ApiTags('Coach')
@Controller('coach/athletes/:athleteId/monitoring')
export class MonitoringViewController {
  constructor(private readonly monitoringView: MonitoringViewService) {}

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get()
  @ApiOperation({
    summary: "An athlete's weeks of load and wellness, against their norm",
    description:
      'Daily load and form, and each followed value with the usual band of every day, from `from` to `to` (YYYY-MM-DD, at most 91 days).',
  })
  @ApiParam({ name: 'athleteId', type: Number })
  @ApiResponse({ status: 200, description: 'The series of the range' })
  @ApiResponse({ status: 403, description: 'FEATURE_LOCKED' })
  @ApiResponse({ status: 404, description: 'Not an athlete the user coaches' })
  view(
    @JwtUser() user: AuthUser,
    @Param('athleteId', ParseIntPipe) athleteId: number,
    @Query(new ZodValidationPipe(monitoringViewQuerySchema))
    query: MonitoringViewQuery,
  ): Promise<MonitoringViewDto> {
    return this.monitoringView.view(user, athleteId, query);
  }
}
