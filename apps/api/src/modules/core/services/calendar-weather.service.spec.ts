import { ForbiddenException, Logger, NotFoundException } from '@nestjs/common';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { CalendarWeatherService } from './calendar-weather.service';
import { weatherCell } from './weather/weather-cell';
import { WeatherService } from './weather/weather.service';

const ATHLETE = 24220;
const user = { userId: 7 } as AuthUser;
const start = new Date('2026-12-17T00:00:00.000Z');
const end = new Date('2026-12-23T00:00:00.000Z');

const PLACE = {
  name: 'Dresden, Sachsen, Deutschland',
  latitude: 51.05089,
  longitude: 13.73832,
};
const DRESDEN = weatherCell(PLACE.latitude, PLACE.longitude);
const LEIPZIG = weatherCell(51.3397, 12.3731);

type Day = {
  date: string;
  tempMaxC: number;
  tempMinC: number;
  weatherCode: number;
};

/** The seven days the calendar shows, today first */
function week(): Day[] {
  const days: Day[] = [];
  for (let i = 0; i < 7; i++) {
    days.push({
      date: `2026-12-${17 + i}`,
      tempMaxC: 7 + i,
      tempMinC: -1 + i,
      weatherCode: 3,
    });
  }
  return days;
}

/** Answers a tick later: a second caller arrives while the first runs */
function slowWeek(): Promise<Day[]> {
  return new Promise((resolve) => setTimeout(() => resolve(week()), 0));
}

/** Lets a detached refresh run its course */
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

type Build = {
  /** The place the settings hold, or null while the weather is off */
  place?: typeof PLACE | null;
  athlete?: { athleteId: number } | null;
  mayRead?: boolean;
  daily?: () => Promise<Day[]>;
  /** When the stored week was last asked, or null for nothing stored */
  stored?: Date | null;
  /** When the calendar weather was last read */
  seen?: Date | null;
};

function build({
  place = PLACE,
  athlete = { athleteId: ATHLETE },
  mayRead = true,
  daily = async () => week(),
  stored = null,
  seen = null,
}: Build = {}) {
  const prisma = {
    athlete: { findUnique: jest.fn(async () => athlete) },
    athleteSettings: {
      findUnique: jest.fn(async () =>
        place
          ? {
              weatherLocationName: place.name,
              weatherLocationLatitude: place.latitude,
              weatherLocationLongitude: place.longitude,
              weatherLocationEnabled: true,
              weatherLastSeenAt: seen,
            }
          : null,
      ),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    weatherForecastDay: {
      findMany: jest.fn(async () => []),
      findFirst: jest.fn(async () => (stored ? { updatedAt: stored } : null)),
      upsert: jest.fn(async () => ({})),
      deleteMany: jest.fn(async () => ({ count: 0 })),
    },
  };
  const abilities = { getFor: jest.fn(async () => ({ can: () => mayRead })) };
  const weather = { fetchDaily: jest.fn(daily), providerName: 'openmeteo' };
  const service = new CalendarWeatherService(
    prisma as unknown as PrismaService,
    abilities as unknown as CaslAbilityFactory,
    weather as unknown as WeatherService,
  );
  return { service, prisma, abilities, weather };
}

describe('CalendarWeatherService', () => {
  beforeEach(() => {
    // A refresh that fails on purpose logs its warning: keep the run quiet
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('asks Open-Meteo once for the athletes of one town', async () => {
    const { service, weather } = build({ daily: slowWeek });

    await service.getForecast(user, ATHLETE, start, end);
    await service.getForecast(user, ATHLETE + 1, start, end);

    expect(weather.fetchDaily).toHaveBeenCalledTimes(1);
    await flush();
  });

  it('asks for another town while the first is running', async () => {
    const { service, weather } = build({ daily: slowWeek });

    await Promise.all([
      service.refreshIfStale(DRESDEN),
      service.refreshIfStale(LEIPZIG),
    ]);

    expect(weather.fetchDaily).toHaveBeenCalledTimes(2);
    await flush();
  });

  it('asks with the coordinates of the cell, not of the athlete', async () => {
    const { service, weather } = build();

    await service.getForecast(user, ATHLETE, start, end);

    expect(weather.fetchDaily).toHaveBeenCalledWith({
      latitude: 51.06,
      longitude: 13.74,
      days: 7,
    });
    await flush();
  });

  it('answers without waiting for Open-Meteo', async () => {
    const { service } = build({ daily: () => new Promise(() => undefined) });

    await expect(
      service.getForecast(user, ATHLETE, start, end),
    ).resolves.toEqual({ place: PLACE.name, days: [] });
  });

  it('leaves a town that just failed alone, and only that one', async () => {
    const { service, weather } = build({
      daily: () => Promise.reject(new Error('HTTP 500')),
    });

    await service.refreshIfStale(DRESDEN);
    await flush();
    await service.refreshIfStale(DRESDEN);
    expect(weather.fetchDaily).toHaveBeenCalledTimes(1);

    await service.refreshIfStale(LEIPZIG);
    expect(weather.fetchDaily).toHaveBeenCalledTimes(2);
    await flush();
  });

  it('counts an answer without a day as a failure', async () => {
    const { service, weather } = build({ daily: async () => [] });

    await service.refreshIfStale(DRESDEN);
    await flush();
    await service.refreshIfStale(DRESDEN);

    expect(weather.fetchDaily).toHaveBeenCalledTimes(1);
  });

  it('asks again only when the stored week has gone old', async () => {
    const fresh = build({ stored: new Date() });
    await fresh.service.getForecast(user, ATHLETE, start, end);
    expect(fresh.weather.fetchDaily).not.toHaveBeenCalled();

    const old = build({ stored: new Date(Date.now() - 4 * 3600 * 1000) });
    await old.service.getForecast(user, ATHLETE, start, end);
    expect(old.weather.fetchDaily).toHaveBeenCalledTimes(1);
    await flush();
  });

  it('notes once a day that the calendar was opened', async () => {
    const stored = new Date();
    const never = build({ stored });
    await never.service.getForecast(user, ATHLETE, start, end);
    expect(never.prisma.athleteSettings.updateMany).toHaveBeenCalledWith({
      where: { athleteId: ATHLETE },
      data: { weatherLastSeenAt: expect.any(Date) },
    });

    const today = build({ stored, seen: new Date(Date.now() - 3600 * 1000) });
    await today.service.getForecast(user, ATHLETE, start, end);
    expect(today.prisma.athleteSettings.updateMany).not.toHaveBeenCalled();
  });

  it('serves the forecast when that note cannot be written', async () => {
    const { service, prisma } = build({ stored: new Date() });
    prisma.athleteSettings.updateMany.mockRejectedValue(new Error('down'));

    await expect(
      service.getForecast(user, ATHLETE, start, end),
    ).resolves.toMatchObject({ place: PLACE.name });
    await flush();
  });

  it('refuses an athlete the user does not reach', async () => {
    const { service, prisma } = build({ mayRead: false });

    await expect(
      service.getForecast(user, ATHLETE, start, end),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.weatherForecastDay.findMany).not.toHaveBeenCalled();
  });

  it('answers not found for an unknown athlete', async () => {
    const { service } = build({ athlete: null });

    await expect(
      service.getForecast(user, ATHLETE, start, end),
    ).rejects.toThrow(NotFoundException);
  });

  it('shows nothing while the weather is switched off', async () => {
    const { service, prisma, weather } = build({ place: null });

    await expect(
      service.getForecast(user, ATHLETE, start, end),
    ).resolves.toEqual({ place: null, days: [] });
    expect(prisma.weatherForecastDay.findMany).not.toHaveBeenCalled();
    expect(weather.fetchDaily).not.toHaveBeenCalled();
    expect(prisma.athleteSettings.updateMany).not.toHaveBeenCalled();
  });
});
