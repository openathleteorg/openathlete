// @vitest-environment jsdom
import { addDays, startOfDay } from 'date-fns';
import { expect, it } from 'vitest';

import { CALENDAR_WEATHER_DAYS } from '@openathlete/shared';

import { calendarWeatherRange } from './weather.hooks';

const today = new Date(2026, 11, 17, 15, 30);

it('asks for today and the six days after it, whatever the time of day', () => {
  const { start, end } = calendarWeatherRange(today);
  expect(start).toEqual(new Date(2026, 11, 17));
  expect(end).toEqual(new Date(2026, 11, 23));
  expect((end.getTime() - start.getTime()) / 86_400_000).toBe(
    CALENDAR_WEATHER_DAYS - 1,
  );
});

it('never reaches into the past or past the seventh day', () => {
  const { start, end } = calendarWeatherRange(today);
  expect(start).toEqual(startOfDay(today));
  expect(end).toEqual(startOfDay(addDays(today, CALENDAR_WEATHER_DAYS - 1)));
});
