import { BestRecordDto, RECORD_TYPE } from '@openathlete/shared';

import { summarizeTrainingPaces } from './training-paces';

const speed = (distance: number, value: number): BestRecordDto => ({
  recordId: distance,
  type: RECORD_TYPE.SPEED,
  distance,
  duration: null,
  value,
  date: new Date('2026-05-03T22:30:00Z'),
  eventId: null,
  activityName: null,
});

describe('summarizeTrainingPaces', () => {
  it('gives paces as plan_sessions reads them, with their source', () => {
    const paces = summarizeTrainingPaces([[speed(5000, 1197)]], 'Europe/Paris');
    // 19:57 is VDOT 50 in Daniels' published tables
    expect(paces).toMatchObject({
      vdot: 50,
      // 22:30 UTC is already the next day in Paris
      effort: { distanceKm: 5, seconds: 1197, date: '2026-05-04' },
      minPerKm: { threshold: '4:15', interval: '3:55' },
    });
  });

  it('prefers the first set holding a usable effort', () => {
    const season = [speed(5000, 1300)];
    const allTime = [speed(5000, 1100)];
    expect(
      summarizeTrainingPaces([season, allTime], 'UTC')?.effort.seconds,
    ).toBe(1300);
    // 400 m is outside what the formulas cover
    expect(
      summarizeTrainingPaces([[speed(400, 60)], allTime], 'UTC')?.effort
        .seconds,
    ).toBe(1100);
  });

  it('gives nothing without a usable effort', () => {
    expect(summarizeTrainingPaces([[], [speed(400, 60)]], 'UTC')).toBeNull();
  });
});
