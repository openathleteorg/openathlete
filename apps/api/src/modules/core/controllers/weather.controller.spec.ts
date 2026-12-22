import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';

import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { CalendarWeatherService } from '../services/calendar-weather.service';
import { WeatherService } from '../services/weather/weather.service';
import { WeatherController } from './weather.controller';

const user = { userId: 7 } as AuthUser;
const DRESDEN = [{ label: 'Dresden', latitude: 51, longitude: 13 }];

function build(search: jest.Mock = jest.fn().mockResolvedValue([])) {
  const calendarWeather = {
    getForecast: jest.fn().mockResolvedValue({ place: null, days: [] }),
  };
  const controller = new WeatherController(
    calendarWeather as unknown as CalendarWeatherService,
    { searchPlaces: search } as unknown as WeatherService,
  );
  return { controller, calendarWeather, search };
}

describe('WeatherController', () => {
  it('refuses a name too short to be a place', async () => {
    const { controller, search } = build();
    await expect(controller.searchPlaces(' D ', 'de')).rejects.toThrow(
      BadRequestException,
    );
    expect(search).not.toHaveBeenCalled();
  });

  it('answers 503 when the geocoder cannot be reached', async () => {
    // A geocoder that is down is not a place that does not exist: the
    // settings card would tell the athlete their town is unknown
    const { controller } = build(
      jest.fn().mockRejectedValue(new Error('Open-Meteo request failed')),
    );
    await expect(controller.searchPlaces('Dresden', 'de')).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('passes the trimmed name and the language on', async () => {
    const { controller, search } = build(jest.fn().mockResolvedValue(DRESDEN));
    await controller.searchPlaces(' Dresden ', 'de');
    expect(search).toHaveBeenCalledWith('Dresden', 'de');
  });

  it('refuses a range that ends before it starts', () => {
    const { controller, calendarWeather } = build();
    // The dates are checked before the first await: the refusal is thrown,
    // not returned
    expect(() =>
      controller.getAthleteWeather(user, 1, '2026-12-23', '2026-12-17'),
    ).toThrow(BadRequestException);
    expect(calendarWeather.getForecast).not.toHaveBeenCalled();
  });

  it('refuses a range longer than a month view', () => {
    const { controller } = build();
    expect(() =>
      controller.getAthleteWeather(user, 1, '2026-12-01', '2027-02-01'),
    ).toThrow(BadRequestException);
  });

  it('reads the forecast of the range that was asked for', async () => {
    const { controller, calendarWeather } = build();
    await controller.getAthleteWeather(user, 3, '2026-12-17', '2026-12-23');
    expect(calendarWeather.getForecast).toHaveBeenCalledWith(
      user,
      3,
      new Date('2026-12-17T00:00:00.000Z'),
      new Date('2026-12-23T00:00:00.000Z'),
    );
  });
});
