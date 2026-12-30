import axios, { AxiosError, AxiosHeaders } from 'axios';

import { ProviderRateLimitError } from '../errors/provider-rate-limit.error';
import { StravaProviderService } from './strava.provider.service';

jest.mock('node:timers/promises', () => ({
  setTimeout: jest.fn().mockResolvedValue(undefined),
}));

const refusal = (status: number) =>
  new AxiosError('refused', String(status), undefined, undefined, {
    status,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: {},
  });

describe('Strava recording of an imported activity', () => {
  const time = Array.from({ length: 121 }, (_, i) => i * 10);
  const streams = [
    { type: 'time', data: time },
    { type: 'distance', data: time.map((t) => t * 3) },
    { type: 'heartrate', data: time.map((t) => (t < 600 ? 120 : 160)) },
  ];
  const raw = {
    id: 1,
    start_date: '2026-12-20T08:00:00Z',
    sport_type: 'Run',
    laps: [
      {
        name: 'Lap 1',
        start_date: '2026-12-20T08:00:00Z',
        elapsed_time: 600,
        moving_time: 590,
        distance: 1810,
      },
      { start_date: '2026-12-20T08:10:00Z', elapsed_time: 600 },
    ],
  };

  function setup(get: jest.Mock) {
    jest.spyOn(axios, 'get').mockImplementation(get);
    const prisma = {
      athlete: { findUnique: jest.fn().mockResolvedValue({ athleteId: 7 }) },
      event: { create: jest.fn().mockResolvedValue({ eventId: 3 }) },
      eventActivity: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ eventActivityId: 4 }),
      },
    };
    const service = new StravaProviderService(
      prisma as never,
      { get: jest.fn().mockReturnValue('') } as never,
      {} as never,
    );
    const run = () =>
      service.importActivity(
        { athleteId: 7, accessToken: 'a' } as never,
        { externalId: '1', name: 'Run', raw } as never,
      );
    const segments = () =>
      prisma.eventActivity.create.mock.calls[0][0].data.segments.create;
    return { prisma, run, segments };
  }

  afterEach(() => jest.restoreAllMocks());

  it('keeps the laps, with the totals Strava gives', async () => {
    const { run, segments } = setup(
      jest.fn().mockResolvedValue({ data: streams }),
    );
    await run();
    expect(segments()).toEqual([
      expect.objectContaining({
        segmentType: 'LAP',
        name: 'Lap 1',
        startTimeSeconds: 0,
        endTimeSeconds: 600,
        distance: 1810,
        movingTime: 590,
        averageHeartrate: 120,
      }),
      expect.objectContaining({
        name: 'Lap 2',
        startTimeSeconds: 600,
        endTimeSeconds: 1200,
        averageHeartrate: 160,
      }),
    ]);
  });

  it('asks again after a server error', async () => {
    const get = jest
      .fn()
      .mockRejectedValueOnce(refusal(500))
      .mockResolvedValue({ data: streams });
    const { run, segments } = setup(get);
    await run();
    expect(get).toHaveBeenCalledTimes(2);
    expect(segments()).toHaveLength(2);
  });

  it('waits for the quota without leaving an empty event', async () => {
    const { prisma, run } = setup(jest.fn().mockRejectedValue(refusal(429)));
    await expect(run()).rejects.toBeInstanceOf(ProviderRateLimitError);
    expect(prisma.event.create).not.toHaveBeenCalled();
  });

  it('saves an activity Strava has no recording of', async () => {
    const get = jest.fn().mockRejectedValue(refusal(404));
    const { run, segments } = setup(get);
    await run();
    expect(get).toHaveBeenCalledTimes(1);
    expect(segments()).toEqual([]);
  });
});
