import { BestRecordDto, RECORD_TYPE, SPORT_TYPE } from '@openathlete/shared';

import { summarizePerformance } from './performance';

const speed = (
  distance: number,
  value: number,
  date = '2026-05-03T22:30:00Z',
): BestRecordDto => ({
  recordId: distance,
  type: RECORD_TYPE.SPEED,
  distance,
  duration: null,
  value,
  date: new Date(date),
  eventId: null,
  activityName: null,
});
const power = (duration: number, value: number): BestRecordDto => ({
  ...speed(0, value),
  type: RECORD_TYPE.POWER,
  distance: null,
  duration,
});
const none = { period: [], year: [], allTime: [] };

describe('summarizePerformance', () => {
  it('predicts longer races only, as ranges, from the last 12 months', () => {
    const { predictions } = summarizePerformance(
      SPORT_TYPE.RUNNING,
      'Europe/Paris',
      { ...none, year: [speed(5000, 1546)], allTime: [speed(5000, 1400)] },
    );
    // 22:30 UTC is already the next day in Paris
    expect(predictions?.anchor).toEqual({
      distanceKm: 5,
      seconds: 1546,
      display: '25:46',
      date: '2026-05-04',
    });
    expect(predictions?.races.map((race) => race.distanceKm)).toEqual([
      10, 21.098, 42.195,
    ]);
    expect(predictions?.races[0]).toMatchObject({
      fast: 3179,
      slow: 3268,
      display: '52:59 - 54:28',
    });
    expect(predictions?.verdict).toBe('estimate');
  });

  it('compares the all-time records with what the shortest implies', () => {
    const { coherence } = summarizePerformance(SPORT_TYPE.RUNNING, 'UTC', {
      ...none,
      allTime: [speed(1000, 230), speed(5000, 1546), speed(10000, 3150)],
    });
    expect(coherence?.anchor).toMatchObject({ distanceKm: 1, seconds: 230 });
    expect(coherence?.records).toEqual([
      {
        distanceKm: 5,
        fast: '4:05',
        expected: '4:13',
        slow: '4:22',
        actual: '5:09',
      },
      {
        distanceKm: 10,
        fast: '4:12',
        expected: '4:24',
        slow: '4:37',
        actual: '5:15',
      },
    ]);
    expect(coherence?.missingDistancesKm).toContain(42.195);
  });

  it('compares short records alone, as the statistics page does', () => {
    const { coherence } = summarizePerformance(SPORT_TYPE.RUNNING, 'UTC', {
      ...none,
      allTime: [speed(3000, 750), speed(1000, 230)],
    });
    expect(coherence?.anchor.distanceKm).toBe(1);
    expect(coherence?.records).toMatchObject([
      { distanceKm: 3, actual: '4:10' },
    ]);
  });

  it('gives nothing the records do not support', () => {
    const empty = { critical: null, predictions: null, coherence: null };
    expect(summarizePerformance(SPORT_TYPE.RUNNING, 'UTC', none)).toEqual(
      empty,
    );
    // A lone record has nothing to agree with
    expect(
      summarizePerformance(SPORT_TYPE.RUNNING, 'UTC', {
        ...none,
        allTime: [speed(5000, 1546)],
      }).coherence,
    ).toBeNull();
    // Riegel's exponents come from road running
    const records = [speed(5000, 1546), speed(10000, 3150)];
    expect(
      summarizePerformance(SPORT_TYPE.TRAIL_RUNNING, 'UTC', {
        period: records,
        year: records,
        allTime: records,
      }),
    ).toEqual(empty);
  });

  it('fits a critical speed for a runner, a critical power for a rider', () => {
    const run = summarizePerformance(SPORT_TYPE.RUNNING, 'UTC', {
      ...none,
      // 200 m + 4 m/s
      period: [speed(1000, 200), speed(2000, 450), speed(3000, 700)],
    }).critical;
    expect(run).toMatchObject({
      kind: 'speed',
      critical: 4,
      margin: 0,
      reserve: 200,
      pace: '4:10',
      verdict: 'estimate',
    });

    const ride = summarizePerformance(SPORT_TYPE.CYCLING, 'UTC', {
      ...none,
      // 20 kJ + 250 W
      period: [power(200, 350), power(400, 300), power(1000, 270)],
    }).critical;
    expect(ride).toMatchObject({
      kind: 'power',
      critical: 250,
      reserve: 20_000,
      verdict: 'reserved',
    });
    expect(ride).not.toHaveProperty('pace');
  });
});
