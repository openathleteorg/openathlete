import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';

import { CalendarWeatherDay } from '@openathlete/shared';

import { CalendarBody } from './calendar-body';
import { CalendarDayWeather } from './calendar-day-weather';

const state = vi.hoisted(() => ({
  calendar: {} as Record<string, unknown>,
}));
vi.mock('./hooks/use-calendar-context', () => ({
  useCalendarContext: () => state.calendar,
}));
vi.mock('@/hooks/use-units', () => ({
  useUnits: () => ({ unitSystem: 'METRIC' }),
}));
vi.mock('./calendar-week-summary', () => ({ CalendarWeekSummary: () => null }));
// The day cell reduced to its weather line: the rest needs the whole app
vi.mock('./calendar-day', () => ({
  CalendarDay: ({ weatherReserved }: { weatherReserved?: boolean }) => (
    <CalendarDayWeather day={undefined} reserved={weatherReserved} />
  ),
}));

const week = (first: number) =>
  Array.from({ length: 7 }, (_, i) => new Date(2026, 11, first + i));
const rows = (html: string) => html.split('data-day-weather-row').length - 1;

beforeEach(() => {
  state.calendar = {
    displayedWeeks: [week(21), week(28)],
    events: [],
    cycles: [],
    cycleResize: null,
    weatherByDate: {},
    menstrualByDate: {},
  };
});

it('keeps the weather line on every day of a week with a forecast, and only there', () => {
  state.calendar.weatherByDate = {
    '2026-12-31': {
      weatherCode: 61,
      tempMaxC: 9,
      tempMinC: 4,
    } as CalendarWeatherDay,
  };
  expect(rows(renderToStaticMarkup(<CalendarBody />))).toBe(7);
});

it('gives no height away without any forecast', () => {
  expect(rows(renderToStaticMarkup(<CalendarBody />))).toBe(0);
});
