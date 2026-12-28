/** One result of the place search, as the settings' picker lists it */
export type WeatherPlaceSuggestion = {
  /** "Dresden, Sachsen, Deutschland": what the picker shows and stores */
  label: string;
  latitude: number;
  longitude: number;
};

/** What the calendar shows under a day: the forecast at the athlete's place */
export type CalendarWeatherDay = {
  /** Local date at that place, YYYY-MM-DD */
  date: string;
  tempMaxC?: number | null;
  tempMinC?: number | null;
  /** WMO weather code: the icon and its label come from it */
  weatherCode?: number | null;
};

/** Forecast of the days the calendar asks for, with the place they belong to */
export type CalendarWeatherResponseDto = {
  /** Null when the athlete has set no place: nothing to show */
  place: string | null;
  days: CalendarWeatherDay[];
};
