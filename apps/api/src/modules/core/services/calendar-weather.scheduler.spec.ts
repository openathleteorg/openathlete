import { ConfigService } from '@nestjs/config';

import { ApiEnvSchemaType } from '@openathlete/shared';

import { CalendarWeatherScheduler } from './calendar-weather.scheduler';
import { CalendarWeatherService } from './calendar-weather.service';

const configWith = (worker: boolean) =>
  ({
    get: (key: string) =>
      key === 'ENABLE_ACTIVITY_PROCESSING' ? worker : undefined,
  }) as unknown as ConfigService<ApiEnvSchemaType, true>;

/** Athletes 1..n, of which the fresh ones need no call */
function setup(worker: boolean, athletes: number[], fresh: number[]) {
  const service = {
    athletesWithPlace: jest.fn().mockResolvedValue(athletes),
    needsRefresh: jest.fn((athleteId: number) =>
      Promise.resolve(!fresh.includes(athleteId)),
    ),
    refresh: jest.fn().mockResolvedValue(7),
  };
  const scheduler = new CalendarWeatherScheduler(
    service as unknown as CalendarWeatherService,
    configWith(worker),
  );
  return { scheduler, service };
}

it('asks nothing where no activity processing runs', async () => {
  const { scheduler, service } = setup(false, [1], []);
  expect(await scheduler.refreshAll(new Date())).toBe(0);
  expect(service.athletesWithPlace).not.toHaveBeenCalled();
});

it('skips a place whose stored week is still fresh', async () => {
  const { scheduler, service } = setup(true, [1, 2], [1]);
  expect(await scheduler.refreshAll(new Date())).toBe(1);
  expect(service.refresh).toHaveBeenCalledTimes(1);
  expect(service.refresh).toHaveBeenCalledWith(2);
});

it('keeps going when one place fails', async () => {
  const { scheduler, service } = setup(true, [1, 2], []);
  service.refresh.mockRejectedValueOnce(new Error('HTTP 500'));
  expect(await scheduler.refreshAll(new Date())).toBe(1);
});
