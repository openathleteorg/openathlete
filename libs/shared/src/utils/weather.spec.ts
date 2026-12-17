import { expect, it } from 'vitest';

import {
  isRemarkableWeather,
  weatherKindFromCode,
  weatherSeverity,
} from './weather';

it('groups the WMO codes into the kinds the icon shows', () => {
  expect(weatherKindFromCode(0)).toBe('clear');
  expect(weatherKindFromCode(1)).toBe('partly');
  expect(weatherKindFromCode(3)).toBe('cloudy');
  expect(weatherKindFromCode(45)).toBe('fog');
  expect(weatherKindFromCode(53)).toBe('drizzle');
  expect(weatherKindFromCode(63)).toBe('rain');
  expect(weatherKindFromCode(80)).toBe('rain');
  expect(weatherKindFromCode(73)).toBe('snow');
  expect(weatherKindFromCode(86)).toBe('snow');
  expect(weatherKindFromCode(95)).toBe('thunder');
});

it('never reads a missing or unknown code as sunshine', () => {
  expect(weatherKindFromCode(null)).toBe('cloudy');
  expect(weatherKindFromCode(undefined)).toBe('cloudy');
  expect(weatherKindFromCode(4)).toBe('cloudy');
});

it('calls heat, cold, rain and snow remarkable, mild weather not', () => {
  expect(isRemarkableWeather({ tempMaxC: 28 })).toBe(true);
  expect(isRemarkableWeather({ tempMaxC: 27.9 })).toBe(false);
  expect(isRemarkableWeather({ tempMinC: 2 })).toBe(true);
  expect(isRemarkableWeather({ tempMinC: 2.1 })).toBe(false);
  expect(isRemarkableWeather({ tempMaxC: 15, weatherCode: 61 })).toBe(true);
  expect(isRemarkableWeather({ tempMaxC: 15, weatherCode: 71 })).toBe(true);
  expect(isRemarkableWeather({ tempMaxC: 15, weatherCode: 95 })).toBe(true);
  expect(isRemarkableWeather({ tempMaxC: 15, weatherCode: 3 })).toBe(false);
});

it('raises a thunderstorm above the rest: an alert, not a watch', () => {
  expect(weatherSeverity({ tempMaxC: 22, weatherCode: 95 })).toBe('alert');
  expect(weatherSeverity({ tempMaxC: 22, weatherCode: 99 })).toBe('alert');
  // A thunderstorm on a hot day stays an alert
  expect(weatherSeverity({ tempMaxC: 31, weatherCode: 95 })).toBe('alert');
});

it('watches rain, snow, heat and cold, and nothing else', () => {
  expect(weatherSeverity({ tempMaxC: 15, weatherCode: 61 })).toBe('watch');
  expect(weatherSeverity({ tempMaxC: 15, weatherCode: 73 })).toBe('watch');
  expect(weatherSeverity({ tempMaxC: 28 })).toBe('watch');
  expect(weatherSeverity({ tempMinC: 2 })).toBe('watch');
  expect(
    weatherSeverity({ tempMaxC: 20, tempMinC: 9, weatherCode: 2 }),
  ).toBeNull();
  // Drizzle does not wet a session through
  expect(weatherSeverity({ tempMaxC: 15, weatherCode: 53 })).toBeNull();
  // No values at all is no verdict
  expect(weatherSeverity({})).toBeNull();
});
