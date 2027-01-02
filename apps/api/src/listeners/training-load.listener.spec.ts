import { Logger } from '@nestjs/common';

import { ActivityImportedEvent } from 'src/events';

import { InsufficientPowerCoverageError } from '../modules/core/helpers/training-load';
import { TrainingLoadListener } from './training-load.listener';

const ATHLETE_ID = 9;
const EVENT_ID = 50;
// 2026-12-22T23:30Z is 2026-12-23 08:30 in Asia/Tokyo: a morning ride whose
// local day (Dec 23) is ahead of the UTC instant's day (Dec 22). Scoring it
// needs the FTP lookup window to open on the LOCAL day, not the raw UTC
// instant, or an FTP dated that same local day is silently missed.
const START_DATE = new Date('2026-12-22T23:30:00Z');
const TOKYO_DAY_START = new Date('2026-12-23T00:00:00.000Z');

function setup(stream: unknown = { watts: [200, 210], time: [0, 1] }) {
  const prisma = {
    eventActivity: {
      findUnique: jest.fn().mockResolvedValue({
        eventActivityId: 5,
        eventId: EVENT_ID,
        sport: 'CYCLING',
        stream,
        event: { athleteId: ATHLETE_ID, startDate: START_DATE },
      }),
    },
    athleteMetric: { findFirst: jest.fn().mockResolvedValue(null) },
    athlete: {
      findUnique: jest.fn().mockResolvedValue({
        userId: 42,
        user: { timeZone: 'Asia/Tokyo', email: 'tokyo@example.com' },
      }),
    },
  };
  const trainingLoadService = {
    getFtp: jest.fn().mockResolvedValue(250),
    calculateActivityLoad: jest.fn().mockResolvedValue(undefined),
  };
  const listener = new TrainingLoadListener(
    trainingLoadService as never,
    prisma as never,
  );
  return { listener, trainingLoadService };
}

const imported = () =>
  new ActivityImportedEvent({
    eventActivityId: 5,
    eventId: EVENT_ID,
    bulkImport: false,
  });

describe('TrainingLoadListener', () => {
  it('looks the FTP up on the activity local day, not the raw UTC instant', async () => {
    const { listener, trainingLoadService } = setup();

    await listener.handleActivityImport(imported());

    expect(trainingLoadService.getFtp).toHaveBeenCalledWith(
      ATHLETE_ID,
      'CYCLING',
      TOKYO_DAY_START,
    );
    // Regression guard: the raw UTC instant (Dec 22) must not be passed.
    expect(trainingLoadService.getFtp.mock.calls[0][2]).not.toEqual(START_DATE);
  });

  it('scores POWER_TSS once an FTP exists for that local day', async () => {
    const { listener, trainingLoadService } = setup();

    await listener.handleActivityImport(imported());

    expect(trainingLoadService.calculateActivityLoad).toHaveBeenCalledWith(
      expect.objectContaining({ athlete: { athleteId: ATHLETE_ID } }),
      EVENT_ID,
      'POWER_TSS',
    );
  });

  it('reports a ride with too little power as skipped, a failure as an error', async () => {
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    try {
      const { listener, trainingLoadService } = setup();
      const fail = (reason: Error) =>
        trainingLoadService.calculateActivityLoad.mockImplementation(
          (_user: unknown, _eventId: unknown, type: string) =>
            type === 'POWER_TSS' ? Promise.reject(reason) : Promise.resolve(),
        );

      fail(new InsufficientPowerCoverageError(0.5));
      await listener.handleActivityImport(imported());
      expect(error).not.toHaveBeenCalled();

      fail(new Error('database down'));
      await listener.handleActivityImport(imported());
      expect(error).toHaveBeenCalledTimes(1);
    } finally {
      error.mockRestore();
    }
  });

  it('does not score POWER_TSS without a device watts stream', async () => {
    const { listener, trainingLoadService } = setup({ time: [0, 1] });

    await listener.handleActivityImport(imported());

    expect(trainingLoadService.getFtp).not.toHaveBeenCalled();
    expect(trainingLoadService.calculateActivityLoad).not.toHaveBeenCalled();
  });
});
