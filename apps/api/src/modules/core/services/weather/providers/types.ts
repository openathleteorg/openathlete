export type WeatherSample = {
  distM: number;
  timeSec: number;
  lat: number;
  lon: number;
  temperatureC?: number;
  apparentTemperatureC?: number;
  humidityPct?: number;
  precipitationMm?: number;
  rainMm?: number;
  snowfallCm?: number;
  cloudCoverPct?: number;
  windSpeed10mKmh?: number;
  windGusts10mKmh?: number;
  shortwaveRadiationWm2?: number;
  sunshineDurationSec?: number;
  isDay?: boolean;
};

export type WeatherQuery = {
  // activity context
  startDate: Date;
  points: { lat: number; lon: number; distM: number; timeSec: number }[];
};

/** One day of the forecast the calendar shows under a day */
export type DailyForecastDay = {
  /** Local date at the place, YYYY-MM-DD */
  date: string;
  /** Highest temperature of the day, in Celsius */
  tempMaxC?: number;
  /** Lowest temperature of the day, in Celsius */
  tempMinC?: number;
  /** WMO weather code: the calendar icon and its label come from it */
  weatherCode?: number;
};

export type DailyForecastQuery = {
  latitude: number;
  longitude: number;
  /** Days from today at the place, today the first (1-16) */
  days: number;
};

/** A place the athlete can pick, as the settings' search lists it */
export type PlaceSearchResult = {
  label: string;
  latitude: number;
  longitude: number;
};

export interface WeatherProvider {
  name: string;
  // Returns weather samples aligned to provided points (same order/length)
  fetchSamples(q: WeatherQuery): Promise<WeatherSample[]>;
  // Day by day forecast at one place, for the calendar
  fetchDaily(q: DailyForecastQuery): Promise<DailyForecastDay[]>;
  // Places matching what the athlete typed, to pick the forecast's place;
  // the names come back in the language it asks in
  searchPlaces(query: string, language?: string): Promise<PlaceSearchResult[]>;
}
