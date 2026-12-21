import {
  BadRequestException,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Query,
  ServiceUnavailableException,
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

import { CalendarWeatherResponseDto } from '@openathlete/shared';

import { RATE_LIMITS } from 'src/common/security/rate-limits';
import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { CalendarWeatherService } from '../services/calendar-weather.service';
import { WeatherService } from '../services/weather/weather.service';

/** How far a single calendar read may ask: a month view spans five weeks */
const MAX_RANGE_DAYS = 45;

@ApiTags('Weather')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), UserTypeGuard)
@Controller('weather')
export class WeatherController {
  constructor(
    private readonly calendarWeather: CalendarWeatherService,
    private readonly weather: WeatherService,
  ) {}

  @Get('places')
  @Throttle(RATE_LIMITS.publicWrite)
  @ApiOperation({
    summary: 'Search a place for the calendar weather',
    description:
      'Resolves what the athlete types in the settings ("Dresden") to places with coordinates, in the language asked for. The picked coordinates are stored with the athlete settings: the daily forecast asks with them, never with text.',
  })
  @ApiQuery({ name: 'q', type: String, required: true, example: 'Dresden' })
  @ApiQuery({
    name: 'lang',
    type: String,
    required: false,
    example: 'de',
    description:
      'Language of the place names, the interface one (de, en, es, fr, it, ja, nl, pl, pt-BR). Unset or unknown: English',
  })
  @ApiResponse({ status: 200, description: 'Matching places, at most eight' })
  @ApiResponse({ status: 400, description: 'Text shorter than 2 characters' })
  @ApiResponse({
    status: 503,
    description: 'The geocoder cannot be reached: not the same as no place',
  })
  async searchPlaces(
    @Query('q') q: string | undefined,
    @Query('lang') lang: string | undefined,
  ) {
    const query = (q ?? '').trim();
    if (query.length < 2) {
      throw new BadRequestException('A place name needs at least 2 characters');
    }
    try {
      return await this.weather.searchPlaces(query, lang);
    } catch {
      // A geocoder that cannot be reached is this instance's problem, not a
      // place that does not exist: without the difference the settings would
      // tell the athlete their town is unknown
      throw new ServiceUnavailableException(
        'The place search cannot be reached, try again later',
      );
    }
  }

  @Get('athlete/:athleteId')
  @ApiOperation({
    summary: 'Get the calendar weather of an athlete',
    description:
      'The forecast at the place the athlete set in their settings, day by day, for the range the calendar is showing. Only today and the six days that follow have values: days beyond come back absent and the calendar renders nothing for them. Without a place the answer is `{ place: null, days: [] }`. A stored run that has gone old is asked for again in the background: the read never waits for Open-Meteo.',
  })
  @ApiParam({ name: 'athleteId', type: Number, example: 1 })
  @ApiQuery({
    name: 'start',
    type: String,
    required: true,
    example: '2026-12-17',
  })
  @ApiQuery({
    name: 'end',
    type: String,
    required: true,
    example: '2026-12-23',
  })
  @ApiResponse({ status: 200, description: 'The forecast of that range' })
  @ApiResponse({ status: 400, description: 'Bad dates, or more than 45 days' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Not allowed to read this athlete' })
  getAthleteWeather(
    @JwtUser() user: AuthUser,
    @Param('athleteId', ParseIntPipe) athleteId: number,
    @Query('start') start: string,
    @Query('end') end: string,
  ): Promise<CalendarWeatherResponseDto> {
    const from = dayKey(start, 'start');
    const to = dayKey(end, 'end');
    if (to.getTime() < from.getTime()) {
      throw new BadRequestException('end comes before start');
    }
    if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * 24 * 3600 * 1000) {
      throw new BadRequestException(
        `the range is at most ${MAX_RANGE_DAYS} days`,
      );
    }
    return this.calendarWeather.getForecast(user, athleteId, from, to);
  }
}

/** A YYYY-MM-DD key as the UTC midnight the forecast rows are stored under */
function dayKey(value: string | undefined, name: string): Date {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BadRequestException(`${name} must be YYYY-MM-DD`);
  }
  return new Date(`${value}T00:00:00.000Z`);
}
