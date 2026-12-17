/**
 * WMO weather codes, grouped into the handful of kinds the calendar shows.
 * The code is what Open-Meteo returns ("weathercode"); its full meaning is
 * https://open-meteo.com/en/docs (WMO Weather interpretation codes).
 */
export type WeatherKind =
  | 'clear'
  | 'partly'
  | 'cloudy'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'snow'
  | 'thunder';

/**
 * Days of forecast the calendar shows, today included: the days a training
 * week is planned over. Nothing earlier is asked for or stored.
 */
export const CALENDAR_WEATHER_DAYS = 7;

/** The most days Open-Meteo's forecast API answers, today included */
export const FORECAST_DAYS_LIMIT = 16;

/** The kind a code falls into; unknown codes read as cloudy, never as sun */
export function weatherKindFromCode(
  code: number | null | undefined,
): WeatherKind {
  if (code == null) return 'cloudy';
  if (code === 0) return 'clear';
  if (code === 1) return 'partly';
  if (code === 2 || code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  // 51-57 drizzle, 61-67 rain, 80-82 showers
  if (code >= 51 && code <= 57) return 'drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  // 71-77 snow, 85-86 snow showers
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  // 95-99 thunderstorm, with or without hail
  if (code >= 95) return 'thunder';
  return 'cloudy';
}

/**
 * How much a day asks for attention:
 * - `alert`: thunderstorms. Lightning is no weather to train in, and a watch
 *   carries only so much;
 * - `watch`: heat (28 °C and up), cold (2 °C and down), rain or snow.
 *
 * Nothing for the mild days, which are the most of the year.
 */
export type WeatherSeverity = 'watch' | 'alert';

type WeatherDayLike = {
  tempMaxC?: number | null;
  tempMinC?: number | null;
  weatherCode?: number | null;
};

export function weatherSeverity(day: WeatherDayLike): WeatherSeverity | null {
  const kind = weatherKindFromCode(day.weatherCode);
  if (kind === 'thunder') return 'alert';
  if (kind === 'rain' || kind === 'snow') return 'watch';
  if (day.tempMaxC != null && day.tempMaxC >= 28) return 'watch';
  if (day.tempMinC != null && day.tempMinC <= 2) return 'watch';
  return null;
}

/**
 * Whether a day is worth a word: heat, cold, rain, snow or a thunderstorm.
 * The same thresholds the activity summary uses, so both speak of the same
 * days as remarkable.
 */
export function isRemarkableWeather(day: WeatherDayLike): boolean {
  return weatherSeverity(day) !== null;
}
