import { ZodValidationPipe } from 'nestjs-zod';

import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import {
  Feature,
  StaffReportDto,
  StaffReportQuery,
  staffReportQuerySchema,
} from '@openathlete/shared';

import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';

import { StaffReportService } from '../services/staff-report.service';

@ApiTags('Coach')
@Controller('coach/report')
export class StaffReportController {
  constructor(
    private readonly reports: StaffReportService,
    private readonly features: FeatureAccessService,
  ) {}

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get()
  @ApiOperation({
    summary: "The staff's weekly report on the group",
    description:
      "Each athlete's state against their norm, what moved in the week (weight, HRV, pain, questionnaires) and the training signals, by group.",
  })
  @ApiQuery({ name: 'week', required: false, description: 'YYYY-Www' })
  @ApiResponse({ status: 200, description: 'The report' })
  @ApiResponse({ status: 403, description: 'FEATURE_LOCKED' })
  async report(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(staffReportQuerySchema))
    query: StaffReportQuery,
  ): Promise<StaffReportDto> {
    await this.features.assertAsCoach(user.userId, Feature.COACH_READINESS);
    return this.reports.build(user.userId, query.week, new Date());
  }
}
