import type { Response } from 'express';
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
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import { InvitationStatus } from '@openathlete/database';
import {
  CoachGettingStartedDto,
  ConfirmCoachEmailDto,
  DemoAthleteDto,
  Feature,
  MetricThresholdDto,
  MetricThresholdParamsDto,
  MetricThresholdsQueryDto,
  SetMetricThresholdsDto,
  SkipGettingStartedStepDto,
  confirmCoachEmailDtoSchema,
  metricThresholdParamsSchema,
  metricThresholdsQuerySchema,
  setMetricThresholdsDtoSchema,
  skipGettingStartedStepSchema,
} from '@openathlete/shared';

import { RATE_LIMITS } from 'src/common/security/rate-limits';
import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { CoachInvitationService } from 'src/modules/auth/services/coach-invitation.service';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';

import { AthleteCalendarExportService } from '../services/athlete-calendar-export.service';
import { CoachGettingStartedService } from '../services/coach-getting-started.service';
import { CoachService } from '../services/coach.service';
import { ConnectNudgeService } from '../services/connect-nudge.service';
import { DemoAthleteService } from '../services/demo-athlete.service';
import { MetricThresholdService } from '../services/metric-threshold.service';

@ApiTags('Coach')
@Controller('coach')
export class CoachController {
  constructor(
    private readonly coachService: CoachService,
    private coachInvitationService: CoachInvitationService,
    private readonly thresholds: MetricThresholdService,
    private readonly features: FeatureAccessService,
    private readonly calendarExport: AthleteCalendarExportService,
    private readonly demoAthletes: DemoAthleteService,
    private readonly gettingStarted: CoachGettingStartedService,
    private readonly connectNudges: ConnectNudgeService,
  ) {}

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('getting-started')
  @ApiOperation({
    summary: "The coach's first steps",
    description:
      'Athletes invited or linked (the demo athlete aside), and whether a session the coach planned reached a watch, a week was planned for one athlete (three sessions or more) and an import from another platform finished. The dashboard lists them until all are done.',
  })
  @ApiResponse({ status: 200, description: 'Where the coach stands' })
  getGettingStarted(
    @JwtUser() user: AuthUser,
  ): Promise<CoachGettingStartedDto> {
    return this.gettingStarted.get(user.userId);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Post('getting-started/skip')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Skip one of the first steps',
    description:
      'The coach marks a step of their getting-started list as done without doing it, for example when their athletes have no watch.',
  })
  @ApiResponse({ status: 200, description: 'The list, with the step skipped' })
  skipGettingStartedStep(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(skipGettingStartedStepSchema))
    body: SkipGettingStartedStepDto,
  ): Promise<CoachGettingStartedDto> {
    return this.gettingStarted.skip(user.userId, body.step);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Throttle(RATE_LIMITS.dataExport)
  @Get('athletes/:athleteId/calendar-export')
  @ApiOperation({
    summary: "Download an athlete's planned calendar",
    description:
      "For a coach to keep a copy of their programming: every planned event of the athlete (sessions with their workouts, races, notes, questionnaires), as one JSON file. Each event names who planned it (createdBy, createdByMe), when that was recorded. Recorded activities are not included: they leave through the athlete's own data export.",
  })
  @ApiParam({ name: 'athleteId', type: Number })
  @ApiResponse({ status: 200, description: 'JSON file download' })
  @ApiResponse({ status: 404, description: 'Not an athlete the user coaches' })
  async exportAthleteCalendar(
    @JwtUser() user: AuthUser,
    @Param('athleteId', ParseIntPipe) athleteId: number,
    @Res() res: Response,
  ) {
    // Checked before the headers: a refusal stays a plain JSON error
    await this.calendarExport.athleteFor(user, athleteId);
    const date = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="openathlete-calendar-${athleteId}-${date}.json"`,
    );
    await this.calendarExport.export(user, athleteId, res);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('dashboard')
  @ApiOperation({
    summary: 'Get coach dashboard data',
    description:
      'Retrieves comprehensive dashboard data for the authenticated coach, including statistics for all coached athletes over a specified period. If no period is provided, defaults to the last 4 weeks. For each athlete, returns planned training sessions, completed activities, planned/completed time, completed distance, last activity date, and compliance percentage (completed sessions / planned sessions * 100).',
  })
  @ApiQuery({
    name: 'start',
    type: String,
    description:
      'Start date of the period (ISO 8601 format). If not provided, defaults to 28 days ago.',
    required: false,
    example: '2024-01-01T00:00:00.000Z',
  })
  @ApiQuery({
    name: 'end',
    type: String,
    description:
      'End date of the period (ISO 8601 format). If not provided, defaults to now. Both start and end must be provided together.',
    required: false,
    example: '2024-01-28T23:59:59.999Z',
  })
  @ApiResponse({
    status: 200,
    description: 'Dashboard data retrieved successfully',
    schema: {
      type: 'object',
      properties: {
        period: {
          type: 'object',
          properties: {
            start: {
              type: 'string',
              format: 'date-time',
              example: '2024-01-01T00:00:00.000Z',
            },
            end: {
              type: 'string',
              format: 'date-time',
              example: '2024-01-28T23:59:59.999Z',
            },
          },
        },
        athletes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              athleteId: { type: 'number', example: 1 },
              firstName: { type: 'string', nullable: true, example: 'John' },
              lastName: { type: 'string', nullable: true, example: 'Doe' },
              email: {
                type: 'string',
                format: 'email',
                nullable: true,
                example: 'athlete@example.com',
              },
              start: {
                type: 'string',
                format: 'date-time',
                example: '2024-01-01T00:00:00.000Z',
              },
              end: {
                type: 'string',
                format: 'date-time',
                example: '2024-01-28T23:59:59.999Z',
              },
              plannedSessions: {
                type: 'number',
                description: 'Number of planned training sessions',
                example: 12,
              },
              completedSessions: {
                type: 'number',
                description: 'Number of completed activity sessions',
                example: 10,
              },
              plannedTime: {
                type: 'number',
                description: 'Total planned time in seconds',
                example: 14400,
              },
              completedTime: {
                type: 'number',
                description: 'Total completed activity time in seconds',
                example: 12000,
              },
              completedDistance: {
                type: 'number',
                description: 'Total completed distance in meters',
                example: 50000,
              },
              lastActivityAt: {
                type: 'string',
                format: 'date-time',
                nullable: true,
                description: 'ISO timestamp of the last completed activity',
                example: '2024-01-27T14:30:00.000Z',
              },
              compliancePercent: {
                type: 'number',
                description:
                  'Compliance percentage (completed sessions / planned sessions * 100)',
                example: 83,
              },
            },
          },
        },
      },
    },
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - invalid or missing authentication token',
  })
  async getDashboard(
    @JwtUser() user: AuthUser,
    @Query('start') start?: string,
    @Query('end') end?: string,
    @Query('compare') compare?: string,
  ) {
    const period =
      start && end ? { start: new Date(start), end: new Date(end) } : undefined;
    // Comparing is a coach tool: without it the dashboard answers alone
    const comparePrevious =
      compare === 'previous' &&
      (await this.features.canAsCoach(user.userId, Feature.COACH_COMPARE));
    // Without the readiness tool, its column gets a teaser, not the values
    const readiness = await this.features.canAsCoach(
      user.userId,
      Feature.COACH_READINESS,
    );
    return this.coachService.getCoachDashboard(user, period, {
      comparePrevious,
      readiness,
    });
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('thresholds')
  @ApiOperation({
    summary: "List the bounds the coach watches on athletes' metrics",
  })
  @ApiQuery({ name: 'athleteId', type: Number, required: false })
  @ApiResponse({ status: 200, description: 'The thresholds' })
  listThresholds(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(metricThresholdsQuerySchema))
    query: MetricThresholdsQueryDto,
  ): Promise<MetricThresholdDto[]> {
    return this.thresholds.list(user, query.athleteId);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Put('thresholds')
  @ApiOperation({
    summary: 'Watch a metric of one or several athletes',
    description:
      'Sets a minimum, a maximum or both on one metric for each athlete given (a whole group at once), replacing their previous bounds. A value past them shows on the dashboard, and notifies the coach once. Only values recorded from now on notify.',
  })
  @ApiResponse({ status: 200, description: 'The thresholds set' })
  @ApiResponse({ status: 403, description: 'Not an athlete the user coaches' })
  async setThresholds(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(setMetricThresholdsDtoSchema))
    dto: SetMetricThresholdsDto,
  ): Promise<MetricThresholdDto[]> {
    // Thresholds already set keep notifying; setting new ones is the perk
    await this.features.assertAsCoach(user.userId, Feature.COACH_THRESHOLDS, {
      athleteIds: dto.athleteIds,
    });
    return this.thresholds.set(user, dto);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Delete('thresholds/:metricThresholdId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Stop watching a metric of an athlete' })
  @ApiResponse({ status: 204, description: 'Removed' })
  @ApiResponse({ status: 404, description: 'Not one of the user’s thresholds' })
  async deleteThreshold(
    @JwtUser() user: AuthUser,
    @Param(new ZodValidationPipe(metricThresholdParamsSchema))
    params: MetricThresholdParamsDto,
  ): Promise<void> {
    await this.thresholds.delete(user, params.metricThresholdId);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Throttle(RATE_LIMITS.publicWrite)
  @Post('athletes/:athleteId/connect-reminder')
  @ApiOperation({
    summary: 'Remind an athlete to connect a watch',
    description:
      'Emails an athlete of the coach who connected no watch. An athlete gets one such reminder every three days at most.',
  })
  @ApiResponse({ status: 201, description: 'When the reminder left' })
  @ApiResponse({ status: 400, description: 'Connected, or a demo athlete' })
  @ApiResponse({ status: 404, description: 'Not an athlete of this coach' })
  @ApiResponse({ status: 429, description: 'CONNECT_REMINDER_TOO_SOON' })
  async remindToConnect(
    @JwtUser() user: AuthUser,
    @Param('athleteId', ParseIntPipe) athleteId: number,
  ): Promise<{ remindedAt: string }> {
    return this.connectNudges.remind(user.userId, athleteId);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Throttle(RATE_LIMITS.publicWrite)
  @Post('demo-athlete')
  @ApiOperation({
    summary: 'Add a demo athlete',
    description:
      'For a coach without athletes: a demo athlete with eight weeks of training, to try the coach views. It cannot sign in, receives nothing and counts in no limit.',
  })
  @ApiResponse({ status: 201, description: 'The demo athlete' })
  @ApiResponse({ status: 409, description: 'The coach already has athletes' })
  async addDemoAthlete(@JwtUser() user: AuthUser): Promise<DemoAthleteDto> {
    return this.demoAthletes.add(user.userId);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Delete('demo-athlete')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove the demo athlete and all its data' })
  @ApiResponse({ status: 204, description: 'Removed' })
  @ApiResponse({ status: 404, description: 'No demo athlete' })
  async removeDemoAthlete(@JwtUser() user: AuthUser): Promise<void> {
    await this.demoAthletes.remove(user.userId);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('invitations/pending')
  @ApiOperation({
    summary: 'Get pending coach invitations',
    description:
      "Retrieves all pending coach invitations (from athletes) that are awaiting acceptance by the authenticated user. These are invitations where the coach's email matches and the status is PENDING. Returns invitations with athlete user information.",
  })
  @ApiResponse({
    status: 200,
    description: 'List of pending invitations retrieved successfully',
    schema: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          coachInvitationId: { type: 'number', example: 1 },
          email: {
            type: 'string',
            format: 'email',
            example: 'coach@example.com',
          },
          token: {
            type: 'string',
            nullable: true,
            description: 'Invitation token (null if coach already has account)',
            example: 'abc123def456...',
          },
          status: {
            type: 'string',
            enum: Object.values(InvitationStatus),
            example: 'PENDING',
          },
          athleteUserId: { type: 'number', example: 1 },
          coachUserId: {
            type: 'number',
            nullable: true,
            description:
              'Coach user ID (null if coach does not have account yet)',
            example: 2,
          },
          athleteUser: {
            type: 'object',
            properties: {
              userId: { type: 'number', example: 1 },
              firstName: { type: 'string', example: 'John' },
              lastName: { type: 'string', example: 'Doe' },
              email: {
                type: 'string',
                format: 'email',
                example: 'athlete@example.com',
              },
            },
          },
          createdAt: {
            type: 'string',
            format: 'date-time',
            example: '2024-01-01T00:00:00.000Z',
          },
          updatedAt: {
            type: 'string',
            format: 'date-time',
            example: '2024-01-01T00:00:00.000Z',
          },
        },
      },
    },
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - invalid or missing authentication token',
  })
  getPendingInvitations(@JwtUser() user: AuthUser) {
    return this.coachInvitationService.getPendingInvitationsForCoach(
      user.userId,
    );
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Throttle(RATE_LIMITS.accountLookup)
  @Post('invitations/confirm-email')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Confirm your email with the link of a coach invitation',
    description:
      'The token of the invitation email proves that the signed-in coach reads the mailbox it was sent to: they can then see and answer the invitations sent to their address.',
  })
  @ApiResponse({ status: 204, description: 'Email address confirmed' })
  @ApiResponse({ status: 404, description: 'Unknown or answered invitation' })
  confirmInvitationEmail(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(confirmCoachEmailDtoSchema))
    body: ConfirmCoachEmailDto,
  ) {
    return this.coachInvitationService.confirmEmail(user.userId, body.token);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Post('invitations/:invitationId/accept')
  @ApiOperation({
    summary: 'Accept a pending coach invitation',
    description:
      'Accepts a pending coach invitation from an athlete. Creates the coach-athlete relationship and updates the invitation status to ACCEPTED. Verifies that the invitation is for the authenticated user and checks subscription limits (athlete limit for coach) before accepting.',
  })
  @ApiParam({
    name: 'invitationId',
    type: Number,
    description: 'ID of the invitation to accept',
    example: 1,
  })
  @ApiResponse({
    status: 200,
    description: 'Invitation accepted successfully',
  })
  @ApiResponse({
    status: 400,
    description:
      'Bad request - invitation not for this user, no longer pending, or coach has reached athlete limit',
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - invalid or missing authentication token',
  })
  @ApiResponse({
    status: 404,
    description: 'Not found - invitation or athlete not found',
  })
  acceptInvitation(
    @JwtUser() user: AuthUser,
    @Param('invitationId', ParseIntPipe) invitationId: number,
  ) {
    return this.coachInvitationService.acceptInvitation(
      user.userId,
      invitationId,
    );
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Post('invitations/:invitationId/reject')
  @ApiOperation({
    summary: 'Reject a pending coach invitation',
    description:
      'Rejects a pending coach invitation from an athlete. Updates the invitation status to REJECTED without creating a coach-athlete relationship. Verifies that the invitation is for the authenticated user.',
  })
  @ApiParam({
    name: 'invitationId',
    type: Number,
    description: 'ID of the invitation to reject',
    example: 1,
  })
  @ApiResponse({
    status: 200,
    description: 'Invitation rejected successfully',
  })
  @ApiResponse({
    status: 400,
    description:
      'Bad request - invitation not for this user or no longer pending',
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - invalid or missing authentication token',
  })
  @ApiResponse({
    status: 404,
    description: 'Not found - invitation not found',
  })
  rejectInvitation(
    @JwtUser() user: AuthUser,
    @Param('invitationId', ParseIntPipe) invitationId: number,
  ) {
    return this.coachInvitationService.rejectInvitation(
      user.userId,
      invitationId,
    );
  }
}
