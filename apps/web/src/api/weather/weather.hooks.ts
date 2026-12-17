import { QueryOptions, useQuery } from '@tanstack/react-query';
import { addDays, format, startOfDay } from 'date-fns';

import { CALENDAR_WEATHER_DAYS, CalendarWeatherDay } from '@openathlete/shared';

import { WeatherAPI } from './weather.api';
import { weatherKeys } from './weather.keys';

const dayKey = (date: Date) => format(date, 'yyyy-MM-dd');

/**
 * The days the calendar shows weather for: today and the six that follow. One
 * week, which is what a training week is planned over; the month and week
 * reads both show these seven days and nothing outside them.
 */
export function calendarWeatherRange(today = new Date()) {
  return {
    start: startOfDay(today),
    end: startOfDay(addDays(today, CALENDAR_WEATHER_DAYS - 1)),
  };
}

/**
 * The forecast at the athlete's place, by date (YYYY-MM-DD). A month and a
 * week ask for the same week, so React Query makes it one request however
 * many days are on screen.
 */
export const useAthleteWeatherQuery = (
  athleteId?: number,
  opt?: QueryOptions<CalendarWeatherDay[]> & { enabled?: boolean },
) => {
  const { start, end } = calendarWeatherRange();
  const from = dayKey(start);
  const to = dayKey(end);

  const query = useQuery({
    ...opt,
    enabled: Boolean(athleteId) && (opt?.enabled ?? true),
    queryFn: async () =>
      (await WeatherAPI.getAthleteWeather(athleteId!, from, to)).days,
    queryKey: [weatherKeys.getAthleteWeather, athleteId, from, to],
    // A forecast changes by the hour at most: no need to ask again on every
    // calendar revisit
    staleTime: 60 * 60 * 1000,
  });

  const byDate: Record<string, CalendarWeatherDay> = {};
  for (const day of query.data ?? []) byDate[day.date] = day;
  return { ...query, byDate };
};

/** Places matching what the athlete types in the settings */
export const useSearchWeatherPlacesQuery = (query: string) =>
  useQuery({
    enabled: query.trim().length >= 2,
    queryFn: () => WeatherAPI.searchPlaces(query),
    queryKey: [weatherKeys.searchPlaces, query],
    // Typing settles before the next search leaves
    staleTime: 5 * 60 * 1000,
  });
