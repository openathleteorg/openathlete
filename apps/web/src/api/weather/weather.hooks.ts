import { QueryOptions, useQuery } from '@tanstack/react-query';
import { addDays, format, startOfDay } from 'date-fns';
import { useEffect, useMemo } from 'react';

import {
  CALENDAR_WEATHER_DAYS,
  CalendarWeatherDay,
  CalendarWeatherResponseDto,
} from '@openathlete/shared';

import { WeatherAPI } from './weather.api';
import { weatherKeys } from './weather.keys';

const dayKey = (date: Date) => format(date, 'yyyy-MM-dd');

/** A place name shorter than this is no search (Hof, As, Of exist) */
export const MIN_PLACE_QUERY = 2;

/**
 * While a place has no stored week yet (the settings save asked for one
 * without waiting): how often the calendar looks again, and how many times,
 * so a place Open-Meteo cannot serve is not asked for ever.
 */
const WAITING_POLL_MS = 2_000;
const WAITING_POLLS = 15;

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
  opt?: QueryOptions<CalendarWeatherResponseDto> & { enabled?: boolean },
) => {
  const { start, end } = calendarWeatherRange();
  const from = dayKey(start);
  const to = dayKey(end);

  const query = useQuery({
    ...opt,
    enabled: Boolean(athleteId) && (opt?.enabled ?? true),
    queryFn: () => WeatherAPI.getAthleteWeather(athleteId!, from, to),
    queryKey: [weatherKeys.getAthleteWeather, athleteId, from, to],
    // A forecast changes by the hour at most: no need to ask again on every
    // calendar revisit
    staleTime: 60 * 60 * 1000,
  });

  const days = useMemo(() => query.data?.days ?? [], [query.data]);
  const byDate = useMemo(() => {
    const map: Record<string, CalendarWeatherDay> = {};
    for (const day of days) map[day.date] = day;
    return map;
  }, [days]);

  // A place is set but nothing is stored yet: the settings save asked
  // Open-Meteo without waiting for it, so the first days appear a moment
  // later. Look again for a while instead of showing nothing for an hour
  const waiting = Boolean(query.data?.place) && days.length === 0;
  const { refetch } = query;
  useEffect(() => {
    if (!waiting) return;
    let polls = 0;
    const id = setInterval(() => {
      polls += 1;
      if (polls > WAITING_POLLS) {
        clearInterval(id);
        return;
      }
      void refetch();
    }, WAITING_POLL_MS);
    return () => clearInterval(id);
  }, [waiting, refetch]);

  return { ...query, byDate };
};

/** Places matching what the athlete types in the settings */
export const useSearchWeatherPlacesQuery = (query: string, language: string) =>
  useQuery({
    enabled: query.trim().length >= MIN_PLACE_QUERY,
    queryFn: () => WeatherAPI.searchPlaces(query, language),
    queryKey: [weatherKeys.searchPlaces, query, language],
    // Refused or unreachable: trying three more times only makes it worse
    retry: false,
    // The rows of the last search stay while the next one is on its way
    placeholderData: (previous) => previous,
    // Typing settles before the next search leaves
    staleTime: 5 * 60 * 1000,
  });
