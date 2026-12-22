import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { ApiEnvSchemaType, FORECAST_DAYS_LIMIT } from '@openathlete/shared';

import {
  DailyForecastDay,
  DailyForecastQuery,
  PlaceSearchResult,
  WeatherProvider,
  WeatherQuery,
  WeatherSample,
} from './types';

type Hourly = {
  time: string[];
  temperature_2m?: number[];
  apparent_temperature?: number[];
  relative_humidity_2m?: number[];
  precipitation?: number[];
  rain?: number[];
  snowfall?: number[];
  cloudcover?: number[];
  windspeed_10m?: number[];
  windgusts_10m?: number[];
  shortwave_radiation?: number[];
  sunshine_duration?: number[];
  is_day?: number[];
};

type Daily = {
  time?: string[];
  temperature_2m_max?: (number | null)[];
  temperature_2m_min?: (number | null)[];
  weather_code?: (number | null)[];
  // The name Open-Meteo used before weather_code, still answered
  weathercode?: (number | null)[];
};

type GeocodingAnswer = {
  results?: {
    name?: string;
    latitude?: number;
    longitude?: number;
    admin1?: string;
    country?: string;
  }[];
};

/** What the daily forecast asks Open-Meteo for, nothing the calendar hides */
const DAILY_VARIABLES = [
  'temperature_2m_max',
  'temperature_2m_min',
  'weather_code',
];

/** Places the picker offers: enough to choose, few enough to read */
const PLACE_RESULTS = 8;

@Injectable()
export class OpenMeteoWeatherProvider implements WeatherProvider {
  name = 'openmeteo';
  private readonly logger = new Logger(OpenMeteoWeatherProvider.name);
  private readonly forecastUrl: string;
  private readonly archiveUrl: string;
  private readonly geocodingUrl: string;

  constructor(configService: ConfigService<ApiEnvSchemaType, true>) {
    const root = withoutTrailingSlash(
      configService.get('OPEN_METEO_BASE_URL', { infer: true }),
    );
    const archiveRoot = withoutTrailingSlash(
      configService.get('OPEN_METEO_ARCHIVE_BASE_URL', { infer: true }),
    );
    const geocodingRoot = withoutTrailingSlash(
      configService.get('OPEN_METEO_GEOCODING_BASE_URL', { infer: true }),
    );
    this.forecastUrl = `${root ?? 'https://api.open-meteo.com'}/v1/forecast`;
    this.archiveUrl = `${archiveRoot ?? root ?? 'https://archive-api.open-meteo.com'}/v1/archive`;
    // The geocoder is its own host on the public Open-Meteo: an instance
    // pointing OPEN_METEO_BASE_URL at its own forecast server keeps the
    // public place search, unless it sets the geocoding one too
    this.geocodingUrl = `${geocodingRoot ?? 'https://geocoding-api.open-meteo.com'}/v1/search`;
  }

  async fetchSamples(q: WeatherQuery): Promise<WeatherSample[]> {
    if (!q.points.length) return [];
    // Group by UTC day to limit calls
    const byDay = new Map<
      string,
      { lat: number; lon: number; idx: number }[]
    >();
    /**
     * Extract UTC date string in YYYY-MM-DD format
     * This ensures we're always working in UTC timezone
     */
    const dayUtc = (d: Date): string => {
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(d.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${dd}`;
    };

    /**
     * Round date to hour in UTC and format as ISO string
     * Result format: YYYY-MM-DDTHH:00:00Z
     * This matches the format returned by OpenMeteo when timezone=UTC
     */
    const isoHourUtc = (d: Date): string => {
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(d.getUTCDate()).padStart(2, '0');
      const hh = String(d.getUTCHours()).padStart(2, '0');
      return `${y}-${m}-${dd}T${hh}:00:00Z`;
    };

    // Precompute per point the absolute date
    const pointsWithDate = q.points.map((p) => ({
      ...p,
      date: new Date(q.startDate.getTime() + p.timeSec * 1000),
    }));

    // One request per grid cell and day, shared by the points that fall in it
    const cells = new Map<string, Promise<Hourly>>();

    const out: WeatherSample[] = new Array(pointsWithDate.length);
    for (let i = 0; i < pointsWithDate.length; i++) {
      const p = pointsWithDate[i];
      const day = dayUtc(p.date);
      const list = byDay.get(day) || [];
      list.push({ lat: p.lat, lon: p.lon, idx: i });
      byDay.set(day, list);
    }

    // For each day, fetch each point's hourly bundle and interpolate to the instant
    for (const [day, items] of byDay.entries()) {
      for (const item of items) {
        const i = item.idx;
        const p = pointsWithDate[i];

        // Determine if we need historical data (archive) or forecast
        // Archive API is available for dates older than ~5 days
        // For recent past (last few days), we still use forecast as archive may not be available yet
        const now = new Date();
        const daysDiff = Math.floor(
          (now.getTime() - p.date.getTime()) / (1000 * 60 * 60 * 24),
        );
        const useArchive = daysDiff > 1;

        const hourly = await this.hourlyForCell(
          cells,
          useArchive,
          day,
          item.lat,
          item.lon,
        );

        // Convert point date to target hour in UTC
        const tIso = isoHourUtc(p.date);

        // Normalize all time strings from API to ISO format with Z suffix
        // OpenMeteo returns times like "2025-10-06T14:00" when timezone=UTC is set
        const times = hourly.time.map((t) => {
          // If already has Z, return as is
          if (t.endsWith('Z')) return t;
          // If it's in format "YYYY-MM-DDTHH:MM", add :00Z
          if (t.length === 16 && t.includes('T')) return `${t}:00Z`;
          // If it's in format "YYYY-MM-DDTHH:MM:SS", add Z
          if (t.length === 19 && t.includes('T')) return `${t}Z`;
          // Fallback: assume it's UTC and add Z
          return `${t}Z`;
        });

        // Find the hour slot that matches our target time
        const idx = times.findIndex((t) => t === tIso);

        // Log for debugging timezone issues
        if (idx < 0) {
          this.logger.warn(
            `Could not find exact hour match. Target: ${tIso}, Available hours: ${times.slice(0, 3).join(', ')}...`,
          );
        }

        // Use the found index or fallback to closest hour
        let i0: number;
        let i1: number;

        if (idx >= 0) {
          // Exact match found
          i0 = idx;
          i1 = Math.min(idx + 1, times.length - 1);
        } else {
          // No exact match - find the closest hour before the target
          const targetTime = p.date.getTime();
          i0 = 0;
          for (let j = 0; j < times.length; j++) {
            const timeMs = Date.parse(times[j]);
            if (timeMs <= targetTime) {
              i0 = j;
            } else {
              break;
            }
          }
          i1 = Math.min(i0 + 1, times.length - 1);
        }

        // Parse timestamps for interpolation
        const t0 = Date.parse(times[i0]);
        const t1 = Date.parse(times[i1]);

        // Calculate interpolation factor (0 to 1)
        const f =
          t1 > t0
            ? Math.min(1, Math.max(0, (p.date.getTime() - t0) / (t1 - t0)))
            : 0;
        const lerp = (a?: number, b?: number) =>
          typeof a === 'number' && typeof b === 'number'
            ? a + f * (b - a)
            : (a ?? b);

        out[i] = {
          distM: p.distM,
          timeSec: p.timeSec,
          lat: p.lat,
          lon: p.lon,
          temperatureC: lerp(
            hourly.temperature_2m?.[i0],
            hourly.temperature_2m?.[i1],
          ),
          apparentTemperatureC: lerp(
            hourly.apparent_temperature?.[i0],
            hourly.apparent_temperature?.[i1],
          ),
          humidityPct: lerp(
            hourly.relative_humidity_2m?.[i0],
            hourly.relative_humidity_2m?.[i1],
          ),
          precipitationMm: lerp(
            hourly.precipitation?.[i0],
            hourly.precipitation?.[i1],
          ),
          rainMm: lerp(hourly.rain?.[i0], hourly.rain?.[i1]),
          snowfallCm: lerp(hourly.snowfall?.[i0], hourly.snowfall?.[i1]),
          cloudCoverPct: lerp(hourly.cloudcover?.[i0], hourly.cloudcover?.[i1]),
          windSpeed10mKmh: lerp(
            hourly.windspeed_10m?.[i0],
            hourly.windspeed_10m?.[i1],
          ),
          windGusts10mKmh: lerp(
            hourly.windgusts_10m?.[i0],
            hourly.windgusts_10m?.[i1],
          ),
          shortwaveRadiationWm2: lerp(
            hourly.shortwave_radiation?.[i0],
            hourly.shortwave_radiation?.[i1],
          ),
          sunshineDurationSec: lerp(
            hourly.sunshine_duration?.[i0],
            hourly.sunshine_duration?.[i1],
          ),
          isDay:
            typeof hourly.is_day?.[i0] === 'number'
              ? (f < 0.5 ? hourly.is_day?.[i0] : hourly.is_day?.[i1]) === 1
              : undefined,
        };
      }
    }

    return out;
  }

  /**
   * Day by day forecast at one place, in one request. `timezone=auto` makes
   * Open-Meteo bucket the days at the place itself: a 23:00 ride in Dresden
   * belongs to the German day, wherever the server runs.
   *
   * The count is clamped to what the API answers, so a range the calendar
   * cannot be served stays empty instead of failing the request.
   */
  async fetchDaily(q: DailyForecastQuery): Promise<DailyForecastDay[]> {
    const days = clamp(q.days, 1, FORECAST_DAYS_LIMIT);
    const url = new URL(this.forecastUrl);
    url.searchParams.set('latitude', String(q.latitude));
    url.searchParams.set('longitude', String(q.longitude));
    url.searchParams.set('daily', DAILY_VARIABLES.join(','));
    url.searchParams.set('timezone', 'auto');
    url.searchParams.set('forecast_days', String(days));
    const body = await this.request<{ daily?: Daily }>(url);
    const daily = body?.daily;
    const dates = daily?.time ?? [];
    return dates.map((date, i) => ({
      date,
      tempMaxC: value(daily?.temperature_2m_max?.[i]),
      tempMinC: value(daily?.temperature_2m_min?.[i]),
      weatherCode: value((daily?.weather_code ?? daily?.weathercode)?.[i]),
    }));
  }

  /**
   * Places matching what the athlete typed. Open-Meteo answers a name with its
   * coordinates, so the name is resolved once and the daily forecast never
   * asks with text. The names come back in the language the app speaks
   * (`de`, `pt-BR` ...), so the picker does not mix languages.
   */
  async searchPlaces(
    query: string,
    language?: string,
  ): Promise<PlaceSearchResult[]> {
    const trimmed = query.trim();
    if (trimmed.length < 2) return [];
    const url = new URL(this.geocodingUrl);
    url.searchParams.set('name', trimmed);
    url.searchParams.set('count', String(PLACE_RESULTS));
    url.searchParams.set('language', geocodingLanguage(language));
    url.searchParams.set('format', 'json');
    const body = await this.request<GeocodingAnswer>(url);
    return (body?.results ?? [])
      .filter(
        (r) =>
          typeof r.latitude === 'number' &&
          typeof r.longitude === 'number' &&
          typeof r.name === 'string',
      )
      .map((r) => ({
        label: [r.name, r.admin1, r.country].filter(Boolean).join(', '),
        latitude: r.latitude as number,
        longitude: r.longitude as number,
      }));
  }

  /**
   * The hourly bundle of the grid cell around a point. Points come every
   * 500 m and loops pass the same places again, while the weather models are
   * no finer than a few kilometres: asking once per cell and day keeps a long
   * activity from spending dozens of calls of Open-Meteo's free quota on
   * identical answers.
   */
  private hourlyForCell(
    cells: Map<string, Promise<Hourly>>,
    archive: boolean,
    day: string,
    lat: number,
    lon: number,
  ): Promise<Hourly> {
    const cellLat = (Math.round(lat / CELL_DEGREES) * CELL_DEGREES).toFixed(2);
    const cellLon = (Math.round(lon / CELL_DEGREES) * CELL_DEGREES).toFixed(2);
    const key = `${archive}|${day}|${cellLat}|${cellLon}`;
    let hourly = cells.get(key);
    if (!hourly) {
      const url = new URL(archive ? this.archiveUrl : this.forecastUrl);
      url.searchParams.set('latitude', cellLat);
      url.searchParams.set('longitude', cellLon);
      url.searchParams.set('hourly', HOURLY_VARIABLES.join(','));
      url.searchParams.set('timezone', 'UTC');
      url.searchParams.set('start_date', day);
      url.searchParams.set('end_date', day);
      hourly = this.request<{ hourly?: Hourly }>(url).then(
        (body) => body?.hourly ?? { time: [] },
      );
      cells.set(key, hourly);
    }
    return hourly;
  }

  // Only busy (429) and unavailable (5xx) answers get a second try
  private async request<T>(url: URL): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const signal = AbortSignal.timeout(this.timeoutMs);
      const res = await this.fetchWithin(url, signal);
      if (res.ok) return this.readJson<T>(res, signal);
      // An unread body holds the socket until garbage collection
      await res.body?.cancel().catch(() => undefined);
      if ((res.status !== 429 && res.status < 500) || attempt >= 1)
        throw new Error(`HTTP ${res.status}`);
      await new Promise((r) => setTimeout(r, this.retryDelayMs));
    }
  }

  private async fetchWithin(url: URL, signal: AbortSignal): Promise<Response> {
    try {
      return await fetch(url.toString(), { signal });
    } catch (err) {
      throw this.failure(err, signal);
    }
  }

  // The body is read under the same signal, so a stalled body also times out
  private async readJson<T>(res: Response, signal: AbortSignal): Promise<T> {
    try {
      return (await res.json()) as T;
    } catch (err) {
      if (signal.aborted) throw this.failure(err, signal);
      throw new Error('Open-Meteo returned a non-JSON body');
    }
  }

  private failure(err: unknown, signal: AbortSignal): Error {
    if (signal.aborted)
      return new Error(`Open-Meteo timed out after ${this.timeoutMs}ms`);
    const message = err instanceof Error ? err.message : String(err);
    // fetch says only "fetch failed": the reason (ENOTFOUND, ECONNREFUSED) is in its cause
    const reason = causeReason(err);
    return Object.assign(
      new Error(
        `Open-Meteo request failed: ${message}${reason ? ` (${reason})` : ''}`,
      ),
      { cause: err },
    );
  }

  protected retryDelayMs = 2000;
  protected timeoutMs = 10_000;
}

function withoutTrailingSlash(url: string | undefined): string | undefined {
  return url?.replace(/\/+$/, '') || undefined;
}

/** Open-Meteo answers null for a day it has no value for */
function value(v: number | null | undefined): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

/** A day count Open-Meteo can answer, whole and inside its limits */
function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** The languages the geocoder answers in; anything else reads as English */
const GEOCODING_LANGUAGES = new Set([
  'de',
  'en',
  'es',
  'fr',
  'it',
  'ja',
  'nl',
  'pl',
  'pt',
]);

/**
 * The language code the geocoder knows, from the app's locale (de, pt-BR) or
 * the user's saved one (PT_BR). A region is dropped: the geocoder speaks the
 * language, not the country.
 */
function geocodingLanguage(language: string | undefined): string {
  const base = (language ?? '').toLowerCase().replace(/_/g, '-').split('-')[0];
  return GEOCODING_LANGUAGES.has(base) ? base : 'en';
}

function causeReason(err: unknown): string | undefined {
  const cause = (err as { cause?: unknown } | null)?.cause;
  if (!cause || typeof cause !== 'object') return undefined;
  const { code, message } = cause as { code?: unknown; message?: unknown };
  if (typeof code === 'string') return code;
  return typeof message === 'string' ? message : undefined;
}

/** About 2 km: as fine as the finest models Open-Meteo serves in Europe */
const CELL_DEGREES = 0.02;

const HOURLY_VARIABLES = [
  'temperature_2m',
  'apparent_temperature',
  'relative_humidity_2m',
  'precipitation',
  'rain',
  'snowfall',
  'cloudcover',
  'windspeed_10m',
  'windgusts_10m',
  'shortwave_radiation',
  'sunshine_duration',
  'is_day',
];
