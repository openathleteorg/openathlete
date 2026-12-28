import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';

import { ApiEnvSchemaType } from '@openathlete/shared';

import { CalendarWeatherService } from './calendar-weather.service';

/**
 * Asks the forecast of every place whose athletes opened their calendar
 * lately, once a night and again at midday: what the calendar reads under each
 * day is there before the athlete opens it, and the day's own first read only
 * asks when the stored run has gone old (see CalendarWeatherService). One call
 * per grid cell, however many athletes live there.
 *
 * The API and the worker load the same modules and both start this cron:
 * only the worker asks, the switch that gates the activity listeners picks
 * it.
 */
@Injectable()
export class CalendarWeatherScheduler {
  private readonly logger = new Logger(CalendarWeatherScheduler.name);

  constructor(
    private readonly calendarWeather: CalendarWeatherService,
    private readonly config: ConfigService<ApiEnvSchemaType, true>,
  ) {}

  @Cron('0 4,12 * * *')
  async refreshAll(now = new Date()): Promise<number> {
    if (!this.config.get('ENABLE_ACTIVITY_PROCESSING', { infer: true })) {
      return 0;
    }
    await this.dropPastDays(now);
    let refreshed = 0;
    for (const cell of await this.calendarWeather.cellsToWarm(now)) {
      try {
        // A week that is still fresh needs no call, and a read that already
        // asked must not have it asked twice
        if (!(await this.calendarWeather.needsRefresh(cell))) continue;
        const days = await this.calendarWeather.refresh(cell);
        if (days > 0) refreshed++;
      } catch (error) {
        // One place that fails must not stop the others' forecast
        this.logger.warn(
          `Could not refresh the calendar weather of a cell: ${messageOf(error)}`,
        );
      }
    }
    if (refreshed > 0) {
      this.logger.log(
        `Refreshed the calendar weather of ${refreshed} place(s) at ${now.toISOString()}`,
      );
    }
    return refreshed;
  }

  private async dropPastDays(now: Date): Promise<void> {
    try {
      await this.calendarWeather.deletePastDays(now);
    } catch (error) {
      // Rows left over are harmless until the next pass
      this.logger.warn(
        `Could not drop past forecast days: ${messageOf(error)}`,
      );
    }
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
