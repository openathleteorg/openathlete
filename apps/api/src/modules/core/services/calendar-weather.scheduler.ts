import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';

import { CalendarWeatherService } from './calendar-weather.service';

/**
 * Stores the forecast of every athlete who set a place, once a night and
 * again at midday: what the calendar reads under each day is there before
 * the athlete opens it, and the day's own first read only asks when the
 * stored run has gone old (see CalendarWeatherService).
 */
@Injectable()
export class CalendarWeatherScheduler {
  private readonly logger = new Logger(CalendarWeatherScheduler.name);

  constructor(private readonly calendarWeather: CalendarWeatherService) {}

  @Cron('0 4,12 * * *')
  async refreshAll(now = new Date()): Promise<number> {
    const athleteIds = await this.calendarWeather.athletesWithPlace();
    let refreshed = 0;
    for (const athleteId of athleteIds) {
      try {
        const days = await this.calendarWeather.refresh(athleteId);
        if (days > 0) refreshed++;
      } catch (error) {
        // One athlete's place that Open-Meteo no longer knows must not stop
        // the others' forecast
        this.logger.warn(
          `Could not refresh the calendar weather of athlete ${athleteId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    if (refreshed > 0) {
      this.logger.log(
        `Refreshed the calendar weather of ${refreshed} athlete(s) at ${now.toISOString()}`,
      );
    }
    return refreshed;
  }
}
