import { format } from 'date-fns';

import { CalendarWeatherDay } from '@openathlete/shared';

/** Whether any day of the week has a forecast, so all its days keep the line */
export function weekHasWeather(
  week: Date[],
  weatherByDate: Record<string, CalendarWeatherDay>,
): boolean {
  return week.some((day) => !!weatherByDate[format(day, 'yyyy-MM-dd')]);
}
