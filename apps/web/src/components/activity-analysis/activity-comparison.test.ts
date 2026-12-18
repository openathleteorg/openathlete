import { unitsFor } from '@/utils/units';
import { describe, expect, it } from 'vitest';

import { EVENT_TYPE, Event, SPORT_TYPE } from '@openathlete/shared';

import {
  ComparableActivity,
  comparisonProblem,
  comparisonRows,
  comparisonStatKeys,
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
});
