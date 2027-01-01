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
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import {
  CreateMenstrualPeriodDto,
  MENSTRUAL_FLOW,
  MENSTRUAL_SYMPTOM,
  MENSTRUAL_SYMPTOM_SEVERITY,
  MenstrualCycleDto,
  MenstrualDayLogDto,
  MenstrualPeriodDto,
  MenstrualRangeDto,
  MenstrualSettingsDto,
  MenstrualShareDto,
  SaveMenstrualDayLogDto,
  UpdateMenstrualPeriodDto,
  UpdateMenstrualSettingsDto,
  createMenstrualPeriodDtoSchema,
  menstrualRangeDtoSchema,
  saveMenstrualDayLogDtoSchema,
  updateMenstrualPeriodDtoSchema,
  updateMenstrualSettingsDtoSchema,
} from '@openathlete/shared';

import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { MenstrualCycleService } from '../services/menstrual-cycle.service';

const day = { type: 'string', format: 'date', example: '2026-03-10' };

/**
 * Dates the athlete logged travel in bodies, never in URLs: proxies keep
 * URLs in their access logs.
 */
@ApiTags('Menstrual cycle')
@ApiBearerAuth()
@ApiResponse({
  status: 401,
  description: 'Unauthorized - invalid or missing authentication token',
})
@UseGuards(AuthGuard('jwt'), UserTypeGuard)
@Controller('menstrual-cycle')
export class MenstrualCycleController {
  constructor(private readonly menstrualCycle: MenstrualCycleService) {}

  @Get()
  @ApiOperation({
    summary: 'Get the periods, day logs and cycle of an athlete',
    description:
      "Returns every logged period, the day logs of the range, and a summary as of the athlete's today: cycle day, recent cycle lengths and regularity. A coach reads it only for an athlete who shares it with them, and never gets the settings.",
  })
  @ApiQuery({
    name: 'athleteId',
    type: Number,
    required: false,
    description: "Defaults to the authenticated user's athlete",
  })
  @ApiQuery({ name: 'from', required: false, description: 'First day log' })
  @ApiQuery({ name: 'to', required: false, description: 'Last day log' })
  @ApiResponse({ status: 200, description: 'The logged data and its summary' })
  @ApiResponse({
    status: 403,
    description:
      'Forbidden - tracking is off (code MENSTRUAL_TRACKING_OFF), or the athlete does not share it with this coach',
  })
  getCycle(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(menstrualRangeDtoSchema))
    range: MenstrualRangeDto,
    @Query('athleteId', new ParseIntPipe({ optional: true }))
    athleteId?: number,
  ): Promise<MenstrualCycleDto> {
    return this.menstrualCycle.getCycle(user, range, athleteId);
  }

  @Delete()
  @HttpCode(204)
  @ApiOperation({
    summary: 'Delete all menstrual cycle data',
    description:
      'Deletes the periods, day logs, settings and shares of the authenticated athlete, whether the tracking is on or off. The tracking is off afterwards.',
  })
  @ApiResponse({ status: 204, description: 'Everything was deleted' })
  deleteAll(@JwtUser() user: AuthUser): Promise<void> {
    return this.menstrualCycle.deleteAll(user);
  }

  @Get('settings')
  @ApiOperation({
    summary: 'Get the tracking settings of the authenticated athlete',
    description:
      'Everything is off until the athlete turns it on. hasData says whether data is stored, so the app can offer to delete it.',
  })
  @ApiResponse({ status: 200, description: 'The settings' })
  getSettings(@JwtUser() user: AuthUser): Promise<MenstrualSettingsDto> {
    return this.menstrualCycle.getSettings(user);
  }

  @Patch('settings')
  @ApiOperation({
    summary: 'Change the tracking settings',
    description:
      "Only the fields given change. Turning the tracking off hides the data from the athlete and their coaches but deletes nothing. aiEnabled lets OpenAthlete's own AI use the data, never an MCP client.",
  })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean' },
        hormonalContraception: { type: 'boolean', nullable: true },
        aiEnabled: { type: 'boolean' },
        alertsPaused: { type: 'boolean' },
      },
    },
  })
  @ApiResponse({ status: 200, description: 'The settings after the change' })
  @ApiResponse({
    status: 403,
    description: 'Forbidden - other settings need the tracking on',
  })
  updateSettings(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(updateMenstrualSettingsDtoSchema))
    dto: UpdateMenstrualSettingsDto,
  ): Promise<MenstrualSettingsDto> {
    return this.menstrualCycle.updateSettings(user, dto);
  }

  @Post('periods')
  @ApiOperation({
    summary: 'Log a period',
    description:
      "Days are those of the athlete's calendar. Leave endDate out while the period lasts: it then counts for ten days at most, and another one can start after them.",
  })
  @ApiBody({
    schema: {
      type: 'object',
      properties: { startDate: day, endDate: { ...day, nullable: true } },
      required: ['startDate'],
    },
  })
  @ApiResponse({ status: 201, description: 'The period' })
  @ApiResponse({
    status: 400,
    description: 'Bad request - a day to come, or an end before the start',
  })
  @ApiResponse({ status: 403, description: 'Forbidden - tracking is off' })
  @ApiResponse({
    status: 409,
    description: 'Conflict - another period covers these days',
  })
  createPeriod(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(createMenstrualPeriodDtoSchema))
    dto: CreateMenstrualPeriodDto,
  ): Promise<MenstrualPeriodDto> {
    return this.menstrualCycle.createPeriod(user, dto);
  }

  @Patch('periods/:menstrualPeriodId')
  @ApiOperation({
    summary: 'Change a period',
    description: 'Only the fields given change; a null endDate clears the end.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      properties: { startDate: day, endDate: { ...day, nullable: true } },
    },
  })
  @ApiResponse({ status: 200, description: 'The period after the change' })
  @ApiResponse({
    status: 400,
    description: 'Bad request - a day to come, or an end before the start',
  })
  @ApiResponse({ status: 403, description: 'Forbidden - tracking is off' })
  @ApiResponse({ status: 404, description: 'Not found - no such period' })
  @ApiResponse({
    status: 409,
    description: 'Conflict - another period covers these days',
  })
  updatePeriod(
    @JwtUser() user: AuthUser,
    @Param('menstrualPeriodId', ParseIntPipe) menstrualPeriodId: number,
    @Body(new ZodValidationPipe(updateMenstrualPeriodDtoSchema))
    dto: UpdateMenstrualPeriodDto,
  ): Promise<MenstrualPeriodDto> {
    return this.menstrualCycle.updatePeriod(user, menstrualPeriodId, dto);
  }

  @Delete('periods/:menstrualPeriodId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a period' })
  @ApiResponse({ status: 204, description: 'The period was deleted' })
  @ApiResponse({ status: 403, description: 'Forbidden - tracking is off' })
  @ApiResponse({ status: 404, description: 'Not found - no such period' })
  deletePeriod(
    @JwtUser() user: AuthUser,
    @Param('menstrualPeriodId', ParseIntPipe) menstrualPeriodId: number,
  ): Promise<void> {
    return this.menstrualCycle.deletePeriod(user, menstrualPeriodId);
  }

  @Put('days')
  @ApiOperation({
    summary: 'Save the flow and symptoms of a day',
    description:
      'Replaces what was saved for that day. What is left out counts as not recorded; a flow of NONE or a severity of 0 says there was no bleeding or no such symptom.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        date: day,
        flow: {
          type: 'string',
          enum: Object.values(MENSTRUAL_FLOW),
          nullable: true,
        },
        symptoms: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              symptom: {
                type: 'string',
                enum: Object.values(MENSTRUAL_SYMPTOM),
              },
              severity: {
                type: 'integer',
                minimum: MENSTRUAL_SYMPTOM_SEVERITY.ABSENT,
                maximum: MENSTRUAL_SYMPTOM_SEVERITY.SEVERE,
                description: '0 absent, 1 mild, 2 moderate, 3 severe',
              },
            },
            required: ['symptom', 'severity'],
          },
        },
      },
      required: ['date'],
    },
  })
  @ApiResponse({ status: 200, description: 'The entry of that day' })
  @ApiResponse({
    status: 400,
    description:
      'Bad request - a day to come, neither flow nor symptom, or a symptom given twice',
  })
  @ApiResponse({ status: 403, description: 'Forbidden - tracking is off' })
  saveDayLog(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(saveMenstrualDayLogDtoSchema))
    dto: SaveMenstrualDayLogDto,
  ): Promise<MenstrualDayLogDto> {
    return this.menstrualCycle.saveDayLog(user, dto);
  }

  @Delete('days/:menstrualDayLogId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete the entry of a day' })
  @ApiResponse({ status: 204, description: 'The entry was deleted' })
  @ApiResponse({ status: 403, description: 'Forbidden - tracking is off' })
  @ApiResponse({ status: 404, description: 'Not found - no such entry' })
  deleteDayLog(
    @JwtUser() user: AuthUser,
    @Param('menstrualDayLogId', ParseIntPipe) menstrualDayLogId: number,
  ): Promise<void> {
    return this.menstrualCycle.deleteDayLog(user, menstrualDayLogId);
  }

  @Get('shares')
  @ApiOperation({ summary: 'List the coaches the athlete shares with' })
  @ApiResponse({ status: 200, description: 'The coaches, oldest share first' })
  getShares(@JwtUser() user: AuthUser): Promise<MenstrualShareDto[]> {
    return this.menstrualCycle.getShares(user);
  }

  @Put('shares/:coachUserId')
  @ApiOperation({
    summary: 'Share with one coach',
    description:
      'Gives one of the coaches of the authenticated athlete read-only access. It ends when the athlete revokes it or the coaching does.',
  })
  @ApiResponse({ status: 200, description: 'The shares after the change' })
  @ApiResponse({ status: 403, description: 'Forbidden - tracking is off' })
  @ApiResponse({
    status: 404,
    description: 'Not found - this user does not coach the athlete',
  })
  share(
    @JwtUser() user: AuthUser,
    @Param('coachUserId', ParseIntPipe) coachUserId: number,
  ): Promise<MenstrualShareDto[]> {
    return this.menstrualCycle.share(user, coachUserId);
  }

  @Delete('shares/:coachUserId')
  @ApiOperation({ summary: 'Stop sharing with a coach' })
  @ApiResponse({ status: 200, description: 'The shares after the change' })
  unshare(
    @JwtUser() user: AuthUser,
    @Param('coachUserId', ParseIntPipe) coachUserId: number,
  ): Promise<MenstrualShareDto[]> {
    return this.menstrualCycle.unshare(user, coachUserId);
  }
}
