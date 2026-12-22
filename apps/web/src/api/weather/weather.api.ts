import client from '@/utils/axios';

import {
  CalendarWeatherResponseDto,
  WeatherPlaceSuggestion,
} from '@openathlete/shared';

/** The paths live here: the calendar weather is its own small surface */
const ROUTES = {
  athleteWeather: (athleteId: number, start: string, end: string) =>
    `/weather/athlete/${athleteId}?start=${start}&end=${end}`,
  places: (query: string, language: string) =>
    `/weather/places?q=${encodeURIComponent(query)}&lang=${encodeURIComponent(language)}`,
};

export class WeatherAPI {
  static async getAthleteWeather(
    athleteId: number,
    start: string,
    end: string,
  ): Promise<CalendarWeatherResponseDto> {
    const res = await client.get(ROUTES.athleteWeather(athleteId, start, end));
    return res.data;
  }

  static async searchPlaces(
    query: string,
    language: string,
  ): Promise<WeatherPlaceSuggestion[]> {
    const res = await client.get(ROUTES.places(query, language));
    return res.data;
  }
}
