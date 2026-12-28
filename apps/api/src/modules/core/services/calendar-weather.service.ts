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

import {
  WeatherCell,
  weatherCell,
  weatherCellKey,
} from './weather/weather-cell';
import { WeatherService } from './weather/weather.service';

/**
 * A forecast older than this is asked again: the day's first calendar read
 * refreshes it, so the numbers follow Open-Meteo's new run without a cron
 * having to be exactly on time.
 */
const STALE_AFTER_MS = 3 * 60 * 60 * 1000;

/**
 * How long a cell that just failed is left alone. Without it a stored week
 * that never arrives (no forecast yet, Open-Meteo down) has the calendar ask
 * again for every read: a tab polling every two seconds would hammer the
 * provider and log a warning each time.
 */
const RETRY_AFTER_FAILURE_MS = 15 * 60 * 1000;

/** The calendar read notes at most this often that it was opened */
const SEEN_INTERVAL_MS = 24 * 60 * 60 * 1000;

/**
 * The scheduler warms the places of athletes whose calendar was opened this
 * recently. The others get their forecast on their next visit.
 */
const SEEN_WITHIN_MS = 14 * 24 * 60 * 60 * 1000;

type AthleteWeatherPlace = {
  name: string;
  latitude: number;
  longitude: number;
  lastSeenAt: Date | null;
};

/**
 * The forecast under the calendar's days. It is stored per grid cell, not per
 * athlete: the athletes of one town share its days and one Open-Meteo call.
 */
@Injectable()
export class CalendarWeatherService {
  private readonly logger = new Logger(CalendarWeatherService.name);
  /** Cells whose forecast is being asked for right now */
  private readonly refreshing = new Set<string>();
  /** When the last attempt of a cell failed */
  private readonly lastFailure = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
    private readonly weather: WeatherService,
  ) {}

  /**
   * The days of the forecast inside a calendar range. Only the coming week is
   * stored: every other day comes back absent and the calendar renders nothing
   * for it, which is what a month or a season mostly holds.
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
    this.markSeen(athleteId, place.lastSeenAt);

    const cell = weatherCell(place.latitude, place.longitude);
    await this.refreshIfStale(cell);

    const days = await this.prisma.weatherForecastDay.findMany({
      where: { ...inCell(cell), date: { gte: start, lte: end } },
      orderBy: { date: 'asc' },
    });
    return { place: place.name, days: days.map(toCalendarDay) };
  }

  /**
   * Asks for a new forecast when nothing is stored for the cell, or only an
   * old run. Never waits for Open-Meteo, so a slow answer holds up neither a
   * calendar page nor a settings save; a failure reads as no forecast.
   */
  async refreshIfStale(cell: WeatherCell): Promise<void> {
    if (await this.needsRefresh(cell)) this.kickRefresh(cell);
  }

  /**
   * Starts a refresh nobody waits for. A second caller while the first is
   * still running joins it instead of asking again: several tabs, or several
   * athletes of one town, spend one call.
   */
  private kickRefresh(cell: WeatherCell): void {
    const key = weatherCellKey(cell);
    if (this.refreshing.has(key)) return;
    if (this.failedRecently(key)) return;
    this.refreshing.add(key);
    void this.refresh(cell)
      .then((days) => {
        // An answer without a single day is a failure too: otherwise the
        // calendar would ask again on every read
        if (days === 0) throw new Error('no day came back');
        // A good run ends the wait; the next read may ask again when needed
        this.lastFailure.delete(key);
      })
      .catch((error: unknown) => {
        // Nobody is waiting on this call, so the failure is only ever seen
        // here: a forecast that stopped coming in must not be silent
        this.lastFailure.set(key, Date.now());
        this.logger.warn(
          `Could not refresh the calendar weather of a cell: ${error instanceof Error ? error.message : String(error)}`,
        );
      })
      .finally(() => this.refreshing.delete(key));
  }

  /** Whether the last attempt of a cell failed too recently to try again */
  private failedRecently(key: string): boolean {
    const failedAt = this.lastFailure.get(key);
    return (
      failedAt !== undefined && Date.now() - failedAt < RETRY_AFTER_FAILURE_MS
    );
  }

  /**
   * Asks the forecast of a cell and stores the seven days the calendar shows,
   * today first. Open-Meteo gets the cell's coordinates, not an athlete's: the
   * stored days never depend on who asked first. Returns how many days were
   * stored.
   */
  async refresh(cell: WeatherCell): Promise<number> {
    const days = await this.weather.fetchDaily({
      ...cell,
      days: CALENDAR_WEATHER_DAYS,
    });
    for (const day of days) {
      const data = {
        tempMaxC: day.tempMaxC ?? null,
        tempMinC: day.tempMinC ?? null,
        weatherCode: day.weatherCode ?? null,
        provider: this.weather.providerName,
      };
      const key = {
        ...inCell(cell),
        date: new Date(`${day.date}T00:00:00.000Z`),
      };
      await this.prisma.weatherForecastDay.upsert({
        where: { cellLatitude_cellLongitude_date: key },
        update: data,
        create: { ...key, ...data },
      });
    }
    return days.length;
  }

  /**
   * Drops the days that are over. No athlete owns the rows, so nothing else
   * ever removes them. Days are local to their place, and west of Greenwich
   * the local day is still yesterday's UTC one: that one stays.
   */
  async deletePastDays(now: Date): Promise<number> {
    const yesterday = new Date(now);
    yesterday.setUTCHours(0, 0, 0, 0);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const { count } = await this.prisma.weatherForecastDay.deleteMany({
      where: { date: { lt: yesterday } },
    });
    return count;
  }

  /**
   * The cells the scheduler keeps warm, each once: the places of the athletes
   * whose calendar was opened recently.
   */
  async cellsToWarm(now: Date): Promise<WeatherCell[]> {
    const rows = await this.prisma.athleteSettings.findMany({
      where: {
        weatherLocationEnabled: true,
        weatherLocationName: { not: null },
        weatherLastSeenAt: { gte: new Date(now.getTime() - SEEN_WITHIN_MS) },
      },
      select: { weatherLocationLatitude: true, weatherLocationLongitude: true },
    });
    const cells = new Map<string, WeatherCell>();
    for (const row of rows) {
      if (
        row.weatherLocationLatitude === null ||
        row.weatherLocationLongitude === null
      )
        continue;
      const cell = weatherCell(
        row.weatherLocationLatitude,
        row.weatherLocationLongitude,
      );
      cells.set(weatherCellKey(cell), cell);
    }
    return [...cells.values()];
  }

  /** Whether the cell's week was never asked, or only long ago */
  async needsRefresh(cell: WeatherCell): Promise<boolean> {
    const newest = await this.prisma.weatherForecastDay.findFirst({
      where: inCell(cell),
      orderBy: { updatedAt: 'desc' },
      select: { updatedAt: true },
    });
    if (!newest) return true;
    return Date.now() - newest.updatedAt.getTime() > STALE_AFTER_MS;
  }

  /**
   * The place the athlete set, or null when the calendar shows no weather
   * (no place, or the calendar weather switched off).
   */
  private async getPlace(
    athleteId: number,
  ): Promise<AthleteWeatherPlace | null> {
    const settings = await this.prisma.athleteSettings.findUnique({
      where: { athleteId },
      select: {
        weatherLocationName: true,
        weatherLocationLatitude: true,
        weatherLocationLongitude: true,
        weatherLocationEnabled: true,
        weatherLastSeenAt: true,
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
      lastSeenAt: settings.weatherLastSeenAt,
    };
  }

  /** Notes that the athlete's calendar weather was read, once a day */
  private markSeen(athleteId: number, lastSeenAt: Date | null): void {
    const now = new Date();
    if (lastSeenAt && now.getTime() - lastSeenAt.getTime() < SEEN_INTERVAL_MS)
      return;
    // Not awaited: the read neither waits for this write nor fails with it
    this.prisma.athleteSettings
      .updateMany({ where: { athleteId }, data: { weatherLastSeenAt: now } })
      .catch((error: unknown) =>
        this.logger.warn(
          `weatherLastSeenAt not saved: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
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

/** The columns that hold a cell */
function inCell(cell: WeatherCell) {
  return { cellLatitude: cell.latitude, cellLongitude: cell.longitude };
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
