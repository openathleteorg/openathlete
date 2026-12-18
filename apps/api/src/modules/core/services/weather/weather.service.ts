import { Injectable } from '@nestjs/common';

import { OpenMeteoWeatherProvider } from './providers/openmeteo.provider';
import {
  DailyForecastDay,
  DailyForecastQuery,
  PlaceSearchResult,
  WeatherProvider,
  WeatherQuery,
  WeatherSample,
} from './providers/types';

@Injectable()
export class WeatherService {
  private readonly provider: WeatherProvider;

  constructor(openMeteo: OpenMeteoWeatherProvider) {
    this.provider = openMeteo;
  }

  fetch(q: WeatherQuery): Promise<WeatherSample[]> {
    return this.provider.fetchSamples(q);
  }

  /** Day by day forecast at a place, for the calendar */
  fetchDaily(q: DailyForecastQuery): Promise<DailyForecastDay[]> {
    return this.provider.fetchDaily(q);
  }

  /** Places matching what the athlete typed, in their language */
  searchPlaces(
    query: string,
    language?: string,
  ): Promise<PlaceSearchResult[]> {
    return this.provider.searchPlaces(query, language);
  }

  get providerName() {
    return this.provider.name;
  }
}
