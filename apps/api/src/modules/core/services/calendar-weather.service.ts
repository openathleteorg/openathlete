import { subject } from '@casl/ability';

import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';

import {
  CALENDAR_WEATHER_DAYS,
  CalendarWeatherDay,
  CalendarWeatherResponseDto,
} from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { WeatherService } from './weather/weather.service';

/**
 * A forecast older than this is asked again: the day's first calendar read
 * refreshes it, so the numbers follow Open-Meteo's new run without a cron
 * having to be exactly on time.
 */
const STALE_AFTER_MS = 3 * 60 * 60 * 1000;

/**
 * How long a place that just failed is left alone. Without it a stored week
 * that never arrives (no forecast yet, Open-Meteo down) has the calendar ask
 * again for every read: a tab polling every two seconds would hammer the
 * provider and log a warning each time.
 */
const RETRY_AFTER_FAILURE_MS = 15 * 60 * 1000;

export type AthleteWeatherPlace = {
  name: string;
  latitude: number;
  longitude: number;
};

@Injectable()
export class CalendarWeatherService {
  private readonly logger = new Logger(CalendarWeatherService.name);
  /** Athlete and place whose forecast is being asked for right now */
  private readonly refreshing = new Set<string>();
  /** When the last attempt of an athlete failed, by athlete id */
  private readonly lastFailure = new Map<number, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
    private readonly weather: WeatherService,
  ) {}

  /**
   * The days of the forecast inside a calendar range. Only today and the six
   * that follow exist: every other day comes back absent and the calendar
   * renders nothing for it, which is what a month or a season mostly holds.
   */
  async getForecast(
    user: AuthUser,
    athleteId: number,
    start: Date,
    end: Date,
  ): Promise<CalendarWeatherResponseDto> {
    await this.assertCanRead(user, athleteId);
    const place = await this.getPlace(athleteId);
    if (!place) return { place: null, days: [] };

    // Nothing stored, or only an old run: ask for a new one without waiting
    // for it, so a slow Open-Meteo never holds up a calendar page. A failure
    // reads as no forecast rather than as an error
    if (await this.needsRefresh(athleteId)) {
      this.kickRefresh(athleteId, place);
    }

    const days = await this.prisma.athleteWeatherForecastDay.findMany({
      where: { athleteId, date: { gte: start, lte: end } },
      orderBy: { date: 'asc' },
    });
    return { place: place.name, days: days.map(toCalendarDay) };
  }

  /**
   * Asks for the forecast of a place without waiting for the answer. A second
   * caller while the first is still running joins it instead of asking again,
   * so a page read by several tabs spends one call.
   */
  kickRefresh(athleteId: number, place: AthleteWeatherPlace): void {
    // Keyed on the place too: a place picked while the old one is still being
    // asked is a second question, not the same one
    const key = inFlightKey(athleteId, place);
    if (this.refreshing.has(key)) return;
    if (this.failedRecently(athleteId)) return;
    this.refreshing.add(key);
    void this.refresh(athleteId, place)
      .then(async (days) => {
        if (days > 0) {
          // A good run ends the wait; the next read may ask again when needed
          this.lastFailure.delete(athleteId);
          return;
        }
        // A place that moved while it was being asked is no failure: the new
        // one asks on its own read. An answer without a single day is one -
        // otherwise the calendar would ask again on every read
        if (!samePlace(place, await this.getPlace(athleteId))) return;
        this.lastFailure.set(athleteId, Date.now());
        this.logger.warn(
          `Could not refresh the calendar weather of athlete ${athleteId}: no day came back`,
        );
      })
      .catch((error: unknown) => {
        // Nobody is waiting on this call, so the failure is only ever seen
        // here: a forecast that stopped coming in must not be silent
        this.lastFailure.set(athleteId, Date.now());
        this.logger.warn(
          `Could not refresh the calendar weather of athlete ${athleteId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      })
      .finally(() => this.refreshing.delete(key));
  }

  /** Whether the last attempt of an athlete failed too recently to try again */
  private failedRecently(athleteId: number): boolean {
    const failedAt = this.lastFailure.get(athleteId);
    return (
      failedAt !== undefined && Date.now() - failedAt < RETRY_AFTER_FAILURE_MS
    );
  }

  /**
   * Asks the forecast for the athlete's place and stores the seven days the
   * calendar shows, today first. Returns how many days were stored; without
   * a place, or with the calendar weather switched off, there is nothing to
   * ask for.
   */
  async refresh(
    athleteId: number,
    given?: AthleteWeatherPlace,
  ): Promise<number> {
    const place = given ?? (await this.getPlace(athleteId));
    if (!place) return 0;

    const days = await this.weather.fetchDaily({
      latitude: place.latitude,
      longitude: place.longitude,
      days: CALENDAR_WEATHER_DAYS,
    });
    if (!days.length) return 0;

    // Saving a place drops the stored week, and Open-Meteo took a moment: the
    // days of the place that was asked must not land after that clear
    if (!samePlace(place, await this.getPlace(athleteId))) return 0;

    for (const day of days) {
      const data = {
        tempMaxC: day.tempMaxC ?? null,
        tempMinC: day.tempMinC ?? null,
        weatherCode: day.weatherCode ?? null,
        provider: this.weather.providerName,
      };
      const date = new Date(`${day.date}T00:00:00.000Z`);
      await this.prisma.athleteWeatherForecastDay.upsert({
        where: { athleteId_date: { athleteId, date } },
        update: data,
        create: { athleteId, date, ...data },
      });
    }

    // Yesterday fell out of the window: the table holds the coming week only
    await this.prisma.athleteWeatherForecastDay.deleteMany({
      where: {
        athleteId,
        date: {
          notIn: days.map((day) => new Date(`${day.date}T00:00:00.000Z`)),
        },
      },
    });

    return days.length;
  }

  /**
   * Drops the stored days of an athlete. Called when the place changes or the
   * weather is switched off: an old place's forecast must not show under the
   * new one, nor stay behind a calendar that shows none.
   */
  async clear(athleteId: number): Promise<void> {
    // A new place starts fresh: the failure of the old one must not hold it
    this.lastFailure.delete(athleteId);
    await this.prisma.athleteWeatherForecastDay.deleteMany({
      where: { athleteId },
    });
  }

  /**
   * The place the athlete set, or null when the calendar shows no weather
   * (no place, or the calendar weather switched off).
   */
  async getPlace(athleteId: number): Promise<AthleteWeatherPlace | null> {
    const settings = await this.prisma.athleteSettings.findUnique({
      where: { athleteId },
      select: {
        weatherLocationName: true,
        weatherLocationLatitude: true,
        weatherLocationLongitude: true,
        weatherLocationEnabled: true,
      },
    });
    if (
      !settings?.weatherLocationEnabled ||
      !settings.weatherLocationName ||
      settings.weatherLocationLatitude === null ||
      settings.weatherLocationLongitude === null
    )
      return null;
    return {
      name: settings.weatherLocationName,
      latitude: settings.weatherLocationLatitude,
      longitude: settings.weatherLocationLongitude,
    };
  }

  /** Athletes with a place, for the scheduler's twice-daily pass */
  async athletesWithPlace(): Promise<number[]> {
    const rows = await this.prisma.athleteSettings.findMany({
      where: {
        weatherLocationEnabled: true,
        weatherLocationName: { not: null },
        weatherLocationLatitude: { not: null },
        weatherLocationLongitude: { not: null },
      },
      select: { athleteId: true },
    });
    return rows.map((row) => row.athleteId);
  }

  /** Whether the stored week was never asked, or only long ago */
  async needsRefresh(athleteId: number): Promise<boolean> {
    const newest = await this.prisma.athleteWeatherForecastDay.findFirst({
      where: { athleteId },
      orderBy: { updatedAt: 'desc' },
      select: { updatedAt: true },
    });
    if (!newest) return true;
    return Date.now() - newest.updatedAt.getTime() > STALE_AFTER_MS;
  }

  /** CASL: the athlete themselves, or a coach of theirs */
  private async assertCanRead(user: AuthUser, athleteId: number) {
    const ability = await this.abilities.getFor({ user });
    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId },
    });
    if (!athlete) throw new NotFoundException('Athlete not found');
    if (!ability.can('read', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to access this athlete');
    }
  }
}

/** The athlete and the place being asked about, as one key */
function inFlightKey(athleteId: number, place: AthleteWeatherPlace): string {
  return `${athleteId}|${place.latitude}|${place.longitude}`;
}

/** Whether the place that was asked is still the one the athlete set */
function samePlace(
  asked: AthleteWeatherPlace,
  current: AthleteWeatherPlace | null,
): boolean {
  return (
    current !== null &&
    current.name === asked.name &&
    current.latitude === asked.latitude &&
    current.longitude === asked.longitude
  );
}

function toCalendarDay(row: {
  date: Date;
  tempMaxC: number | null;
  tempMinC: number | null;
  weatherCode: number | null;
}): CalendarWeatherDay {
  return {
    date: row.date.toISOString().slice(0, 10),
    tempMaxC: row.tempMaxC,
    tempMinC: row.tempMinC,
    weatherCode: row.weatherCode,
  };
}
