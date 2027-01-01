import { unitsFor } from '@/utils/units';
import { describe, expect, it } from 'vitest';

import {
  ActivityStream,
  EVENT_TYPE,
  Event,
  SPORT_TYPE,
} from '@openathlete/shared';

import {
  ComparableActivity,
  comparisonProblem,
  comparisonRows,
  comparisonStatKeys,
  streamComparisonRows,
} from './activity-comparison';

const start = new Date('2026-10-29T07:00:00Z');
const metric = unitsFor('METRIC');
const imperial = unitsFor('IMPERIAL');

function activity(
  overrides: Partial<ComparableActivity> = {},
): ComparableActivity {
  return {
    sport: SPORT_TYPE.RUNNING,
    startDate: start,
    endDate: new Date(start.getTime() + 3000_000),
    movingTime: 3000,
    distance: 10_000,
    // 5:00 /km
    averageSpeed: 10 / 3,
    maxSpeed: 0,
    averageGapSpeed: null,
    elevationGain: 120,
    averageHeartrate: null,
    maxHeartrate: null,
    averageWatts: null,
    weightedAverageWatts: null,
    maxWatts: null,
    averageCadence: null,
    caloriesConsumed: null,
    sweatLostMl: null,
    fluidsIngestedMl: null,
    equipmentId: null,
    trainingLoad: null,
    ...overrides,
  };
}

const row = (
  rows: ReturnType<typeof comparisonRows>,
  key: (typeof rows)[number]['key'],
) => rows.find((r) => r.key === key);

describe('comparisonStatKeys', () => {
  it('lists what either activity shows, in the activity page order', () => {
    const a = activity({ averageHeartrate: 150, maxHeartrate: 175 });
    const b = activity({ averageGapSpeed: 3.4, trainingLoad: 80 });
    expect(comparisonStatKeys(a, b)).toEqual([
      'distance',
      'averageSpeed',
      'gap',
      'movingTime',
      'elevationGain',
      'averageHeartrate',
      'maxHeartrate',
      'trainingLoad',
    ]);
  });

  it('leaves out the equipment, which has no difference', () => {
    const keys = comparisonStatKeys(
      activity({ equipmentId: 1 }),
      activity({ equipmentId: 2 }),
    );
    expect(keys).not.toContain('equipment');
  });

  it('adds the elapsed time when either activity was paused', () => {
    expect(
      comparisonStatKeys(activity(), activity({ movingTime: 2700 })),
    ).toContain('elapsedTime');
  });
});

describe('comparisonRows', () => {
  it('writes a faster run as a negative pace difference', () => {
    const rows = comparisonRows(
      // 4:50 /km against 5:00 /km
      activity({ averageSpeed: 1000 / 290 }),
      activity(),
      metric,
    );
    expect(row(rows, 'averageSpeed')).toEqual({
      key: 'averageSpeed',
      unit: 'min/km',
      a: '4:50',
      b: '5:00',
      difference: '−0:10',
      sign: -1,
    });
  });

  it('writes distances, climbs and durations in the user units, A minus B', () => {
    const a = activity({
      distance: 10_500,
      movingTime: 3125,
      elevationGain: 150,
    });
    const rows = comparisonRows(a, activity(), metric);
    expect(row(rows, 'distance')).toMatchObject({
      unit: 'km',
      a: '10.50',
      b: '10.00',
      difference: '+0.50',
      sign: 1,
    });
    expect(row(rows, 'movingTime')).toMatchObject({
      unit: '',
      a: '52:05',
      b: '50:00',
      difference: '+2:05',
    });
    expect(row(rows, 'elevationGain')).toMatchObject({
      unit: 'm',
      difference: '+30',
    });

    const inMiles = comparisonRows(a, activity(), imperial);
    expect(row(inMiles, 'distance')).toMatchObject({
      unit: 'mi',
      a: '6.52',
      b: '6.21',
      difference: '+0.31',
    });
    expect(row(inMiles, 'averageSpeed')).toMatchObject({ unit: 'min/mi' });
    expect(row(inMiles, 'elevationGain')).toMatchObject({
      unit: 'ft',
      a: '492',
      b: '394',
      difference: '+98',
    });
  });

  it('takes the difference of the values shown, not of the stored ones', () => {
    // 10.004 and 9.996 km both read as 10.00: no difference to show
    const rows = comparisonRows(
      activity({ distance: 10_004 }),
      activity({ distance: 9_996 }),
      metric,
    );
    expect(row(rows, 'distance')).toMatchObject({
      a: '10.00',
      b: '10.00',
      difference: '0.00',
      sign: 0,
    });
  });

  it('compares rides in km/h and power in watts', () => {
    const ride = (speed: number, watts: number) =>
      activity({
        sport: SPORT_TYPE.CYCLING,
        averageSpeed: speed,
        averageWatts: watts,
      });
    const rows = comparisonRows(ride(9, 212.4), ride(8.5, 220), metric);
    expect(row(rows, 'averageSpeed')).toMatchObject({
      unit: 'km/h',
      a: '32.40',
      b: '30.60',
      difference: '+1.80',
    });
    expect(row(rows, 'averagePower')).toMatchObject({
      unit: 'watts',
      a: '212',
      b: '220',
      difference: '−8',
      sign: -1,
    });
  });

  it('shows a value only one activity recorded, without a difference', () => {
    const rows = comparisonRows(
      activity({ averageHeartrate: 148.6 }),
      activity(),
      metric,
    );
    expect(row(rows, 'averageHeartrate')).toMatchObject({
      a: '149',
      b: null,
      difference: null,
      sign: null,
    });
  });

  it('keeps swim paces per 100 m', () => {
    const swim = (speed: number) =>
      activity({ sport: SPORT_TYPE.SWIMMING, averageSpeed: speed });
    const rows = comparisonRows(swim(1), swim(100 / 95), imperial);
    expect(row(rows, 'averageSpeed')).toMatchObject({
      unit: 'min/100 m',
      a: '1:40',
      b: '1:35',
      difference: '+0:05',
    });
  });
});

describe('comparisonProblem', () => {
  const event = (overrides: Partial<Event> = {}) =>
    ({
      eventId: 1,
      type: EVENT_TYPE.ACTIVITY,
      athleteId: 7,
      sport: SPORT_TYPE.RUNNING,
      ...overrides,
    }) as Event;

  it('accepts two activities of the same athlete and sport', () => {
    expect(comparisonProblem(event(), event({ eventId: 2 }))).toBeNull();
  });

  it('refuses what is not an activity', () => {
    expect(comparisonProblem(event(), undefined)).toBe('notFound');
    expect(
      comparisonProblem(
        event(),
        event({ eventId: 2, type: EVENT_TYPE.TRAINING } as Partial<Event>),
      ),
    ).toBe('notFound');
  });

  it('refuses an activity against itself, another athlete or sport', () => {
    expect(comparisonProblem(event(), event())).toBe('notComparable');
    expect(
      comparisonProblem(event(), event({ eventId: 2, athleteId: 8 })),
    ).toBe('notComparable');
    expect(
      comparisonProblem(
        event(),
        event({ eventId: 2, sport: SPORT_TYPE.CYCLING } as Partial<Event>),
      ),
    ).toBe('notComparable');
  });

  it('does not treat two missing athlete IDs as the same athlete', () => {
    expect(
      comparisonProblem(
        event({ athleteId: null }),
        event({ eventId: 2, athleteId: null }),
      ),
    ).toBe('notComparable');
  });
});

describe('streamComparisonRows', () => {
  interface Sample {
    distance: number;
    heartrate: number;
    watts?: number;
  }
  // A sample a minute, for n minutes
  const minutes = (n: number, of: (i: number) => Sample): ActivityStream => {
    const samples = Array.from({ length: n + 1 }, (_, i) => of(i));
    const stream: ActivityStream = {
      time: samples.map((_, i) => i * 60),
      distance: samples.map((sample) => sample.distance),
      heartrate: samples.map((sample) => sample.heartrate),
    };
    if (samples[0].watts !== undefined)
      stream.watts = samples.map((sample) => sample.watts ?? 0);
    return stream;
  };
  // An hour at 3 m/s: steady at 140 bpm, or 140 then 150 bpm
  const steady = minutes(60, (i) => ({ distance: i * 180, heartrate: 140 }));
  const drifting = minutes(60, (i) => ({
    distance: i * 180,
    heartrate: i < 30 ? 140 : 150,
  }));

  it('compares efficiency and drift, pace against heart rate', () => {
    const rows = streamComparisonRows(steady, drifting, SPORT_TYPE.RUNNING);
    expect(rows.map((r) => r.key)).toEqual(['efficiencyFactor', 'decoupling']);
    const [efficiency, decoupling] = rows;
    // 180 m/min over 140 bpm, against 180 over 145
    expect(efficiency).toMatchObject({ a: '1.29', b: '1.24', sign: 1 });
    expect(efficiency.unit).toBe('m/min per beat');
    // (1 - 140/150) = 6.7% of drift for B, none for A
    expect(decoupling).toMatchObject({
      a: '0.0',
      b: '6.7',
      difference: '−6.7',
      sign: -1,
    });
  });

  it('reads both against power only when both have some', () => {
    const withPower = minutes(60, (i) => ({
      distance: i * 180,
      heartrate: 140,
      watts: 280,
    }));
    const rows = streamComparisonRows(withPower, drifting, SPORT_TYPE.RUNNING);
    expect(rows[0].unit).toBe('m/min per beat');
    expect(
      streamComparisonRows(withPower, withPower, SPORT_TYPE.RUNNING)[0],
    ).toMatchObject({ a: '2.00', unit: 'W per beat' });
  });

  it('leaves a decoupling under 20 minutes blank', () => {
    const short = minutes(15, (i) => ({ distance: i * 180, heartrate: 140 }));
    const rows = streamComparisonRows(short, drifting, SPORT_TYPE.RUNNING);
    expect(rows[1]).toMatchObject({ a: null, b: '6.7', difference: null });
  });

  it('leaves invalid derived values blank when the distance stream ends early', () => {
    const truncated = { ...steady, distance: steady.distance!.slice(0, 20) };
    const rows = streamComparisonRows(truncated, drifting, SPORT_TYPE.RUNNING);
    expect(rows).toMatchObject([
      { key: 'efficiencyFactor', a: null, b: '1.24', difference: null },
      { key: 'decoupling', a: null, b: '6.7', difference: null },
    ]);
  });

  it('has no rows without heart rate on both sides', () => {
    const noHeartrate = { time: steady.time, distance: steady.distance };
    expect(
      streamComparisonRows(steady, noHeartrate, SPORT_TYPE.RUNNING),
    ).toEqual([]);
    expect(streamComparisonRows(steady, undefined, SPORT_TYPE.RUNNING)).toEqual(
      [],
    );
  });
});
