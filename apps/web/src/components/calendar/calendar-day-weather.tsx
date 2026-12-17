import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Sun,
} from 'lucide-react';

import {
  CalendarWeatherDay,
  UnitSystem,
  weatherKindFromCode,
  weatherSeverity,
} from '@openathlete/shared';

const ICONS = {
  clear: Sun,
  partly: CloudSun,
  cloudy: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  rain: CloudRain,
  snow: CloudSnow,
  thunder: CloudLightning,
} as const;

/**
 * The colours of a day worth a word, from the app's status tokens: the watch
 * tone for heat, cold, rain and snow, the alert tone for a thunderstorm. Both
 * pass AA on the page and come with the weather icon, so colour is never the
 * only carrier. See weatherSeverity() for the thresholds.
 */
const SEVERITY_CLASS = {
  watch: 'text-status-watch',
  alert: 'text-status-alert font-medium',
} as const;

/** Whole degrees in the user's units: the rows are 11px high, decimals crowd them */
function degrees(
  celsius: number | null | undefined,
  unitSystem: UnitSystem,
): number | undefined {
  if (celsius == null) return undefined;
  return Math.round(unitSystem === 'IMPERIAL' ? celsius * 1.8 + 32 : celsius);
}

/**
 * Icon and the day's high and low, at the place the athlete set in their
 * settings. Shared by the month cell, the week column and the phone's day
 * row, so all show the same numbers in the same tone. Nothing when the day
 * has no forecast.
 */
export function CalendarWeatherLine({
  day,
  className,
}: {
  day: CalendarWeatherDay | undefined;
  className?: string;
}) {
  const units = useUnits();
  if (!day) return null;
  const Icon = ICONS[weatherKindFromCode(day.weatherCode)];
  const max = degrees(day.tempMaxC, units.unitSystem);
  const min = degrees(day.tempMinC, units.unitSystem);
  if (max === undefined && min === undefined) return null;

  const severity = weatherSeverity(day);
  const label = m.calendar_weather_range({
    max: max ?? '–',
    min: min ?? '–',
  });

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 text-[11px] leading-4 tabular-nums',
        severity ? SEVERITY_CLASS[severity] : 'text-muted-foreground',
        className,
      )}
      title={label}
      aria-label={label}
      data-day-weather
      data-day-weather-severity={severity ?? undefined}
    >
      <Icon aria-hidden className="size-3 shrink-0" />
      <span aria-hidden>
        {max !== undefined && `${max}°`}
        {max !== undefined && min !== undefined && ' / '}
        {min !== undefined && `${min}°`}
      </span>
    </span>
  );
}

/**
 * The first line under the day in the month and week grids: the weather line
 * centred in the cell. Nothing when the day has no forecast: no place chosen,
 * or a day outside the coming week.
 */
export function CalendarDayWeather({
  day,
}: {
  day: CalendarWeatherDay | undefined;
}) {
  if (!day) return null;
  return (
    <div className="flex justify-center px-1" data-day-weather-row>
      <CalendarWeatherLine day={day} />
    </div>
  );
}
