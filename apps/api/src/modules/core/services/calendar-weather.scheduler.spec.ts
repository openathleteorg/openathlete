import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { ApiEnvSchemaType } from '@openathlete/shared';

import { CalendarWeatherScheduler } from './calendar-weather.scheduler';
import { CalendarWeatherService } from './calendar-weather.service';
import { WeatherCell } from './weather/weather-cell';

const configWith = (worker: boolean) =>
  ({
    get: (key: string) =>
      key === 'ENABLE_ACTIVITY_PROCESSING' ? worker : undefined,
  }) as unknown as ConfigService<ApiEnvSchemaType, true>;

const DRESDEN = { latitude: 51.06, longitude: 13.74 };
const LEIPZIG = { latitude: 51.34, longitude: 12.38 };

/** The cells to warm, of which the fresh ones need no call */
function setup(worker: boolean, cells: WeatherCell[], fresh: WeatherCell[]) {
  const service = {
    cellsToWarm: jest.fn().mockResolvedValue(cells),
    deletePastDays: jest.fn().mockResolvedValue(0),
    needsRefresh: jest.fn(async (cell: WeatherCell) => !fresh.includes(cell)),
    refresh: jest.fn().mockResolvedValue(7),
  };
  const scheduler = new CalendarWeatherScheduler(
    service as unknown as CalendarWeatherService,
    configWith(worker),
  );
  return { scheduler, service };
}

beforeEach(() => {
  jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

it('does nothing where no activity processing runs', async () => {
  const { scheduler, service } = setup(false, [DRESDEN], []);
  expect(await scheduler.refreshAll(new Date())).toBe(0);
  expect(service.cellsToWarm).not.toHaveBeenCalled();
  expect(service.deletePastDays).not.toHaveBeenCalled();
});

it('skips a place whose stored week is still fresh', async () => {
  const { scheduler, service } = setup(true, [DRESDEN, LEIPZIG], [DRESDEN]);
  expect(await scheduler.refreshAll(new Date())).toBe(1);
  expect(service.refresh).toHaveBeenCalledTimes(1);
  expect(service.refresh).toHaveBeenCalledWith(LEIPZIG);
});

it('keeps going when one place fails', async () => {
  const { scheduler, service } = setup(true, [DRESDEN, LEIPZIG], []);
  service.refresh.mockRejectedValueOnce(new Error('HTTP 500'));
  expect(await scheduler.refreshAll(new Date())).toBe(1);
});

it('drops past days, and still refreshes when that fails', async () => {
  const { scheduler, service } = setup(true, [DRESDEN], []);
  service.deletePastDays.mockRejectedValueOnce(new Error('timeout'));
  const now = new Date();
  expect(await scheduler.refreshAll(now)).toBe(1);
  expect(service.deletePastDays).toHaveBeenCalledWith(now);
});
