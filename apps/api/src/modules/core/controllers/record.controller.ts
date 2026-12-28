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

import { Athlete, RecordType, SportType } from '@openathlete/database';
import {
  CreateRecordExclusionDto,
  GetRecordEffortsQueryDto,
  GetRecordHistoryQueryDto,
  GetRecordsQueryDto,
  createRecordExclusionSchema,
  getRecordEffortsQuerySchema,
  getRecordHistoryQuerySchema,
  getRecordsQuerySchema,
} from '@openathlete/shared';

import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { RecordService } from '../services/record.service';

@ApiTags('Record')
@Controller('record')
export class RecordController {
  constructor(private recordService: RecordService) {}

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get()
  @ApiOperation({
    summary: 'Get best records for an athlete',
    description:
      'Best record at each distance (pace, climbing) or duration (power, heart rate), computed from activity streams. Pass a sport: records of different sports do not compare. Virtual cycling is simulated and returned only with sport=VIRTUAL_RIDE; unfiltered records exclude it. from and to restrict them to activities in a period, to compare seasons. Without athleteId, uses the authenticated user; reading another athlete requires access to them.',
  })
  @ApiQuery({ name: 'sport', enum: SportType, required: false })
  @ApiQuery({ name: 'athleteId', type: Number, required: false })
  @ApiQuery({
    name: 'from',
    type: String,
    format: 'date-time',
    required: false,
    description: 'Records set from this date on',
  })
  @ApiQuery({
    name: 'to',
    type: String,
    format: 'date-time',
    required: false,
    description: 'Records set before this date',
  })
  @ApiResponse({
    status: 200,
    description: 'Best records',
    schema: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          recordId: { type: 'number' },
          type: { type: 'string', enum: Object.values(RecordType) },
          distance: {
            type: 'number',
            nullable: true,
            description: 'Metres covered, for pace and climbing records',
          },
          duration: {
            type: 'number',
            nullable: true,
            description: 'Seconds covered, for power and heart rate records',
          },
          value: {
            type: 'number',
            description:
              'Seconds for SPEED, metres for ELEVATION_GAIN, watts for POWER, bpm for HEARTRATE',
          },
          date: { type: 'string', format: 'date-time' },
          eventId: { type: 'number', nullable: true },
          activityName: { type: 'string', nullable: true },
        },
      },
    },
  })
  @ApiResponse({ status: 403, description: 'Not allowed to read the athlete' })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getRecords(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(getRecordsQuerySchema))
    query: GetRecordsQueryDto,
  ) {
    return this.recordService.getRecords(user, {
      ...query,
      sport: query.sport as SportType | undefined,
    });
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('modeled-metrics')
  @ApiOperation({
    summary: 'Metrics modelled from recent activities',
    description:
      'FTP for running and cycling, modelled from the best power of the last 90 days: the higher of the best hour and 95% of the best 20 minutes. Each value says which effort it comes from; null when no running or cycling activity of the period has 20 minutes of power. Nothing is stored: the athlete decides whether to log the value as a metric.',
  })
  @ApiQuery({
    name: 'athleteId',
    type: Number,
    description:
      "Optional athlete ID. If not provided, uses authenticated user's athlete.",
    required: false,
  })
  @ApiResponse({
    status: 200,
    description: 'Modelled FTP for running and cycling',
  })
  @ApiResponse({ status: 403, description: 'Not allowed to read the athlete' })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getModeledMetrics(
    @JwtUser() user: AuthUser,
    @Query('athleteId', new ParseIntPipe({ optional: true }))
    athleteId?: Athlete['athleteId'],
  ) {
    return this.recordService.getModeledMetrics(user, athleteId);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('power-estimation')
  @ApiOperation({
    summary: "CP / W' / Pmax estimated from recent rides",
    description:
      "Critical power and W' from a Monod-Scherrer fit on the cycling power bests of the last 90 days (the 5-30 min window), and Pmax from the best effort of 60 s or less. A proposal for the athlete to confirm and enter; nothing is saved by this call. Values are null when the records say too little. If no athleteId is provided, uses the authenticated user's athlete.",
  })
  @ApiQuery({
    name: 'athleteId',
    type: Number,
    description:
      "Optional athlete ID. If not provided, uses authenticated user's athlete.",
    required: false,
  })
  @ApiResponse({ status: 200, description: "Estimated CP / W' / Pmax" })
  @ApiResponse({ status: 403, description: 'Not allowed to read the athlete' })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getPowerEstimation(
    @JwtUser() user: AuthUser,
    @Query('athleteId', new ParseIntPipe({ optional: true }))
    athleteId?: Athlete['athleteId'],
  ) {
    return this.recordService.getPowerEstimation(user, athleteId);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('running-economy')
  @ApiOperation({
    summary: 'Running power per unit of speed',
    description:
      'Joules per metre (watts per m/s) on the flat runs of the last 90 days: at most 1% climbing and 3 km or more, counting only the samples run faster than 1.5 m/s. The median of the runs; null without three such runs with power. FTP divided by it gives the threshold speed, to set pace zones from a power threshold.',
  })
  @ApiQuery({
    name: 'athleteId',
    type: Number,
    description:
      "Optional athlete ID. If not provided, uses authenticated user's athlete.",
    required: false,
  })
  @ApiResponse({ status: 200, description: 'Joules per metre, or null' })
  @ApiResponse({ status: 403, description: 'Not allowed to read the athlete' })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getRunningEconomy(
    @JwtUser() user: AuthUser,
    @Query('athleteId', new ParseIntPipe({ optional: true }))
    athleteId?: Athlete['athleteId'],
  ) {
    return this.recordService.getRunningEconomy(user, athleteId);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('sports')
  @ApiOperation({
    summary: 'Sports that have records',
    description:
      'Sports for which the athlete has records, the one with the most activities first. Clients show one sport at a time: mixing sports on one records curve is meaningless.',
  })
  @ApiQuery({
    name: 'athleteId',
    type: Number,
    description:
      "Optional athlete ID. If not provided, uses authenticated user's athlete.",
    required: false,
  })
  @ApiResponse({
    status: 200,
    description: 'Sport types, most frequent first',
    schema: {
      type: 'array',
      items: { type: 'string', enum: Object.values(SportType) },
    },
  })
  @ApiResponse({ status: 403, description: 'Not allowed to read the athlete' })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getRecordSports(
    @JwtUser() user: AuthUser,
    @Query('athleteId', new ParseIntPipe({ optional: true }))
    athleteId?: Athlete['athleteId'],
  ) {
    return this.recordService.getRecordSports(user, athleteId);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('history')
  @ApiOperation({
    summary: 'Records of a sport across the years',
    description:
      'The best at each distance or duration for each year, and the two best activities overall. Excluded efforts are left out.',
  })
  @ApiQuery({ name: 'sport', enum: SportType })
  @ApiQuery({ name: 'athleteId', type: Number, required: false })
  @ApiResponse({ status: 200, description: 'Years and podium' })
  @ApiResponse({ status: 403, description: 'Not allowed to read the athlete' })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getHistory(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(getRecordHistoryQuerySchema))
    query: GetRecordHistoryQueryDto,
  ) {
    return this.recordService.getHistory(user, {
      ...query,
      sport: query.sport as SportType,
    });
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('efforts')
  @ApiOperation({
    summary: 'Efforts at one distance or duration',
    description:
      "Each activity's effort, the best first, for a record's progression. Excluded efforts carry their exclusionId.",
  })
  @ApiQuery({ name: 'sport', enum: SportType })
  @ApiQuery({ name: 'type', enum: RecordType })
  @ApiQuery({ name: 'distance', type: Number, required: false })
  @ApiQuery({ name: 'duration', type: Number, required: false })
  @ApiQuery({ name: 'athleteId', type: Number, required: false })
  @ApiResponse({ status: 200, description: 'Efforts, the best first' })
  @ApiResponse({ status: 403, description: 'Not allowed to read the athlete' })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getEfforts(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(getRecordEffortsQuerySchema))
    query: GetRecordEffortsQueryDto,
  ) {
    return this.recordService.getEfforts(user, query);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('exclusions')
  @ApiOperation({ summary: 'Efforts set aside from the records of a sport' })
  @ApiQuery({ name: 'sport', enum: SportType })
  @ApiQuery({ name: 'athleteId', type: Number, required: false })
  @ApiResponse({ status: 200, description: 'Exclusions, the latest first' })
  @ApiResponse({ status: 403, description: 'Not allowed to read the athlete' })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getExclusions(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(getRecordHistoryQuerySchema))
    query: GetRecordHistoryQueryDto,
  ) {
    return this.recordService.getExclusions(user, {
      ...query,
      sport: query.sport as SportType,
    });
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Post('exclusions')
  @ApiOperation({
    summary: 'Set an effort aside from the records',
    description:
      'Covers one effort, all of a record type in an activity, or the whole activity. The activity stays untouched, and records computed later keep following the exclusion.',
  })
  @ApiResponse({ status: 201, description: 'The exclusion' })
  @ApiResponse({ status: 403, description: 'Not allowed to edit the athlete' })
  @ApiResponse({ status: 404, description: 'Activity not found' })
  createExclusion(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(createRecordExclusionSchema))
    body: CreateRecordExclusionDto,
  ) {
    return this.recordService.createExclusion(user, body);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Delete('exclusions/:recordExclusionId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Give an excluded effort back to the records' })
  @ApiResponse({ status: 204, description: 'Restored' })
  @ApiResponse({ status: 403, description: 'Not allowed to edit the athlete' })
  @ApiResponse({ status: 404, description: 'Exclusion not found' })
  deleteExclusion(
    @JwtUser() user: AuthUser,
    @Param('recordExclusionId', ParseIntPipe) recordExclusionId: number,
  ) {
    return this.recordService.deleteExclusion(user, recordExclusionId);
  }
}
