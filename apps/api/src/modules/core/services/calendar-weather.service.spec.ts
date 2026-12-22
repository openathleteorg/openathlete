import { ForbiddenException, Logger, NotFoundException } from '@nestjs/common';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { CalendarWeatherService } from './calendar-weather.service';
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
const ELSEWHERE = {
  name: 'Leipzig, Sachsen, Deutschland',
  latitude: 51.3397,
  longitude: 12.3731,
};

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
};

function build({
  place = PLACE,
  athlete = { athleteId: ATHLETE },
  mayRead = true,
  daily = async () => week(),
  stored = null,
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
            }
          : null,
      ),
    },
    athleteWeatherForecastDay: {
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

  it('asks Open-Meteo once while a refresh is running', async () => {
    const { service, weather } = build({ daily: slowWeek });

    service.kickRefresh(ATHLETE, PLACE);
    service.kickRefresh(ATHLETE, PLACE);

    expect(weather.fetchDaily).toHaveBeenCalledTimes(1);
    await flush();
  });

  it('leaves a place that just failed alone', async () => {
    const { service, weather } = build({
      daily: () => Promise.reject(new Error('HTTP 500')),
    });

    service.kickRefresh(ATHLETE, PLACE);
    await flush();
    service.kickRefresh(ATHLETE, PLACE);

    expect(weather.fetchDaily).toHaveBeenCalledTimes(1);
  });

  it('counts an answer without a day as a failure', async () => {
    const { service, weather } = build({ daily: async () => [] });

    service.kickRefresh(ATHLETE, PLACE);
    await flush();
    service.kickRefresh(ATHLETE, PLACE);

    expect(weather.fetchDaily).toHaveBeenCalledTimes(1);
  });

  it('asks again once the place was cleared', async () => {
    const { service, weather } = build({
      daily: () => Promise.reject(new Error('HTTP 500')),
    });

    service.kickRefresh(ATHLETE, PLACE);
    await flush();
    await service.clear(ATHLETE);
    service.kickRefresh(ATHLETE, PLACE);

    expect(weather.fetchDaily).toHaveBeenCalledTimes(2);
    await flush();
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

  it('writes nothing when the place changed meanwhile', async () => {
    // The settings already hold another place while the old one was asked
    const { service, prisma } = build({ place: ELSEWHERE });

    await expect(service.refresh(ATHLETE, PLACE)).resolves.toBe(0);
    expect(prisma.athleteWeatherForecastDay.upsert).not.toHaveBeenCalled();
  });

  it('stores the week for the place that is still set', async () => {
    const { service, prisma } = build();

    await expect(service.refresh(ATHLETE, PLACE)).resolves.toBe(7);
    expect(prisma.athleteWeatherForecastDay.upsert).toHaveBeenCalledTimes(7);
  });

  it('refuses an athlete the user does not reach', async () => {
    const { service, prisma } = build({ mayRead: false });

    await expect(
      service.getForecast(user, ATHLETE, start, end),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.athleteWeatherForecastDay.findMany).not.toHaveBeenCalled();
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
    expect(prisma.athleteWeatherForecastDay.findMany).not.toHaveBeenCalled();
    expect(weather.fetchDaily).not.toHaveBeenCalled();
  });
});
