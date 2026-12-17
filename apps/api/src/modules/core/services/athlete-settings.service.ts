import { subject } from '@casl/ability';

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { MetricType } from '@openathlete/database';
import { UpdateAthleteSettingsDto } from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { CalendarWeatherService } from './calendar-weather.service';

@Injectable()
export class AthleteSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
    private readonly calendarWeather: CalendarWeatherService,
  ) {}

  async getSettingsForAthlete(user: AuthUser, athleteId: number) {
    const ability = await this.abilities.getFor({ user });
    // Check access to athlete
    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId: athleteId },
    });
    if (!athlete) throw new NotFoundException('Athlete not found');
    if (!ability.can('read', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to access this athlete');
    }

    const settings = await this.prisma.athleteSettings.findUnique({
      where: { athleteId: athleteId },
    });
    if (settings) return settings;

    // The first pages of a new account ask for the settings at the same
    // time: ON CONFLICT DO NOTHING lets every request create them, and
    // read back the same row, instead of failing on the unique key
    await this.prisma.athleteSettings.createMany({
      data: [{ athleteId }],
      skipDuplicates: true,
    });
    return this.prisma.athleteSettings.findUniqueOrThrow({
      where: { athleteId: athleteId },
    });
  }

  async updateSettings(
    user: AuthUser,
    athleteId: number,
    dto: UpdateAthleteSettingsDto,
  ) {
    const ability = await this.abilities.getFor({ user });
    // Check access to athlete
    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId: athleteId },
    });
    if (!athlete) throw new NotFoundException('Athlete not found');
    if (!ability.can('update', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to update this athlete');
    }

    const pinnedMetrics = dto.pinnedMetrics && [
      ...new Set(dto.pinnedMetrics as MetricType[]),
    ];

    const dismissedRecordSuspects = dto.dismissedRecordSuspects && [
      ...new Set(dto.dismissedRecordSuspects),
    ];

    // The place the calendar forecast is asked for: a name only makes sense
    // with its coordinates, so the two travel together and a name without
    // them is refused instead of stored and never used
    const place = readWeatherPlace(dto);
    const placeFields =
      place === undefined
        ? {}
        : {
            weatherLocationName: place?.name ?? null,
            weatherLocationLatitude: place?.latitude ?? null,
            weatherLocationLongitude: place?.longitude ?? null,
          };

    // Why the forecast stored so far stops being true: a cleared or moved
    // place, or the calendar weather switched off
    const placeWas = await this.prisma.athleteSettings.findUnique({
      where: { athleteId },
      select: { weatherLocationName: true },
    });
    const switchedOff = dto.weatherLocationEnabled === false;
    const placeMoved =
      place !== undefined &&
      (place?.name ?? null) !== (placeWas?.weatherLocationName ?? null);

    // Upsert settings
    const settings = await this.prisma.athleteSettings.upsert({
      where: { athleteId: athleteId },
      create: {
        athleteId: athleteId,
        requireRpe: dto.requireRpe ?? false,
        requireComment: dto.requireComment ?? false,
        requireFeedbackQuestions: dto.requireFeedbackQuestions ?? true,
        ...(pinnedMetrics && { pinnedMetrics }),
        ...(dismissedRecordSuspects && { dismissedRecordSuspects }),
        ...placeFields,
        ...(dto.weatherLocationEnabled !== undefined && {
          weatherLocationEnabled: dto.weatherLocationEnabled,
        }),
      },
      update: {
        ...(dto.requireRpe !== undefined && { requireRpe: dto.requireRpe }),
        ...(dto.requireComment !== undefined && {
          requireComment: dto.requireComment,
        }),
        ...(dto.requireFeedbackQuestions !== undefined && {
          requireFeedbackQuestions: dto.requireFeedbackQuestions,
        }),
        ...(pinnedMetrics && { pinnedMetrics }),
        ...(dismissedRecordSuspects && { dismissedRecordSuspects }),
        ...placeFields,
        ...(dto.weatherLocationEnabled !== undefined && {
          weatherLocationEnabled: dto.weatherLocationEnabled,
        }),
      },
    });

    if (place || placeMoved || switchedOff) {
      // Stored days of another place, or of one now hidden, must not show
      await this.calendarWeather.clear(athleteId);
    }
    // A new place has no forecast yet: ask now, so the calendar shows it
    // right after the settings are saved. A failing Open-Meteo keeps the
    // settings; the day's own read asks again
    if (place && dto.weatherLocationEnabled !== false) {
      await this.calendarWeather
        .refresh(athleteId, place)
        .catch(() => undefined);
    }

    return settings;
  }
}

/**
 * The place from a settings update: `undefined` leaves it as it is, `null`
 * clears it and hides the weather, an object sets it. Coordinates are
 * required with a name: they come from the place search, never typed.
 */
function readWeatherPlace(
  dto: UpdateAthleteSettingsDto,
): { name: string; latitude: number; longitude: number } | null | undefined {
  const {
    weatherLocationName,
    weatherLocationLatitude,
    weatherLocationLongitude,
  } = dto;
  if (weatherLocationName === undefined) {
    // Coordinates alone change nothing: the picker sends the three together
    if (
      weatherLocationLatitude !== undefined ||
      weatherLocationLongitude !== undefined
    ) {
      throw new BadRequestException(
        'weatherLocationName is required with the coordinates',
      );
    }
    return undefined;
  }
  if (weatherLocationName === null) return null;
  if (
    weatherLocationLatitude === undefined ||
    weatherLocationLongitude === undefined
  ) {
    throw new BadRequestException(
      'A weather place needs its latitude and longitude',
    );
  }
  return {
    name: weatherLocationName,
    latitude: weatherLocationLatitude,
    longitude: weatherLocationLongitude,
  };
}
