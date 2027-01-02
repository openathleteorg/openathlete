import { describe, expect, it } from 'vitest';

import { ActivityStream, SPORT_TYPE } from '@openathlete/shared';

import {
  compareStreams,
  comparisonAxes,
  comparisonXSeries,
  readingAt,
  trackExtent,
} from './stream-alignment';

const range = <T>(n: number, f: (i: number) => T): T[] =>
  Array.from({ length: n }, (_, i) => f(i));

const RUN = SPORT_TYPE.RUNNING;

// 10 minutes, a sample a second, at 3 m/s, heart rate rising 1 bpm a minute
const everySecond: ActivityStream = {
  time: range(601, (i) => i),
  distance: range(601, (i) => i * 3),
  heartrate: range(601, (i) => 120 + i / 60),
};
// 15 minutes, a sample every 5 seconds, at 2.5 m/s, recorded from t = 100
const everyFive: ActivityStream = {
  time: range(181, (i) => 100 + i * 5),
  distance: range(181, (i) => 50 + i * 12.5),
  heartrate: range(181, (i) => 140 + (i * 5) / 60),
  watts: range(181, (i) => 200 + i),
};

const value = (reading: ReturnType<typeof readingAt>) =>
  reading.state === 'value' ? reading.value : reading.state;

describe('comparisonXSeries', () => {
  it('measures time and distance from the start of each activity', () => {
    expect(comparisonXSeries(everyFive, 'time')!.slice(0, 3)).toEqual([
      0, 5, 10,
    ]);
    expect(comparisonXSeries(everyFive, 'distance')!.slice(0, 3)).toEqual([
      0, 12.5, 25,
    ]);
  });

  it('leaves the time a paused timer let pass out of the moving time', () => {
    const paused: ActivityStream = {
      time: [0, 10, 20, 320, 330],
      // Paused from 20 s to 320 s
      timerPaused: [0, 0, 1, 0, 0],
    };
    expect(comparisonXSeries(paused, 'time')).toEqual([0, 10, 20, 320, 330]);
    expect(comparisonXSeries(paused, 'moving')).toEqual([0, 10, 20, 20, 30]);
  });

  it('has no distance for an activity whose distance never moves', () => {
    const indoor = { time: [0, 1, 2], distance: [0, 0, 0] };
    expect(comparisonXSeries(indoor, 'distance')).toBeUndefined();
    expect(comparisonXSeries({ time: [0, 1, 2] }, 'distance')).toBeUndefined();
    expect(comparisonXSeries({}, 'time')).toBeUndefined();
  });

  it('uses time when no recorded distance advances within the time samples', () => {
    for (const distance of [
      [NaN, 0, 0],
      [8, 7, 6],
      [0, 0, 0, 5],
    ]) {
      const indoor = { time: [0, 1, 2], distance };
      expect(comparisonAxes(indoor, everyFive)).toEqual(['time']);
    }
  });

  it('never goes back, so that it can be searched', () => {
    const noisy = { time: [0, 1, 2, 3], distance: [0, 5, 4, 9] };
    expect(comparisonXSeries(noisy, 'distance')).toEqual([0, 5, 5, 9]);
  });

  it('starts from the first value recorded when the first sample dropped out', () => {
    const dropout = {
      time: [NaN, 10, 11, 12],
      distance: [NaN, 103, 106, 109],
    } as ActivityStream;
    expect(comparisonXSeries(dropout, 'distance')).toEqual([0, 0, 3, 6]);
    expect(comparisonXSeries(dropout, 'time')).toEqual([0, 0, 1, 2]);
  });
});

describe('comparisonAxes', () => {
  it('offers distance only when both activities have one', () => {
    expect(comparisonAxes(everySecond, everyFive)).toEqual([
      'distance',
      'time',
    ]);
    const treadmill = { time: [0, 60], heartrate: [130, 140] };
    expect(comparisonAxes(everySecond, treadmill)).toEqual(['time']);
  });

  it('offers the moving time only when both activities paused', () => {
    const paused = { ...everyFive, timerPaused: range(181, (i) => +(i === 9)) };
    // Without pauses, A may come from a source that never says when it paused
    expect(comparisonAxes(everySecond, paused)).toEqual(['distance', 'time']);
    const alsoPaused = {
      ...everySecond,
      timerPaused: range(601, (i) => +(i === 60)),
    };
    expect(comparisonAxes(alsoPaused, paused)).toEqual([
      'distance',
      'time',
      'moving',
    ]);
  });
});

describe('compareStreams', () => {
  it("lists either activity's tracks in the order the sport reads them", () => {
    const comparison = compareStreams(everySecond, everyFive, RUN, 'time');
    // Speed from distance, heart rate from both, power from B alone
    expect(comparison.tracks).toEqual(['speed', 'heartrate', 'power']);
    expect(comparison.a!.values.power).toBeUndefined();
    expect(comparison.b!.values.power).toHaveLength(181);
  });

  it('spans the longer activity', () => {
    expect(compareStreams(everySecond, everyFive, RUN, 'time').domain).toEqual([
      0, 900,
    ]);
    expect(
      compareStreams(everySecond, everyFive, RUN, 'distance').domain,
    ).toEqual([0, 2250]);
  });

  it('reads one activity alone when the other recorded nothing', () => {
    const comparison = compareStreams(everySecond, {}, RUN, 'time');
    expect(comparison.b).toBeNull();
    expect(comparison.tracks).toEqual(['speed', 'heartrate']);
    expect(comparison.domain).toEqual([0, 600]);
  });
});

describe('readingAt', () => {
  const comparison = compareStreams(everySecond, everyFive, RUN, 'time');

  it('reads each activity at the same time, not the same sample', () => {
    // Sample 150 is 2:30 into A but 12:30 into B
    expect(value(readingAt(comparison.a, 'heartrate', 150))).toBeCloseTo(122.5);
    expect(value(readingAt(comparison.b, 'heartrate', 150))).toBeCloseTo(142.5);
  });

  it('interpolates between the samples around the cursor', () => {
    // B at 12 s: 2/5 of the way from 200 W to 201 W
    expect(value(readingAt(comparison.b, 'power', 12))).toBeCloseTo(202.4);
  });

  it('reads both at the same distance', () => {
    const byDistance = compareStreams(everySecond, everyFive, RUN, 'distance');
    // 900 m: 300 s into A, 360 s into B
    expect(value(readingAt(byDistance.a, 'heartrate', 900))).toBeCloseTo(125);
    expect(value(readingAt(byDistance.b, 'heartrate', 900))).toBeCloseTo(146);
  });

  it('reads nothing past the end of the shorter activity', () => {
    expect(readingAt(comparison.a, 'heartrate', 700)).toEqual({
      state: 'none',
    });
    expect(value(readingAt(comparison.b, 'heartrate', 700))).toBeCloseTo(
      151.67,
    );
  });

  it('reads nothing for a track the activity did not record', () => {
    expect(readingAt(comparison.a, 'power', 100)).toEqual({ state: 'none' });
    expect(readingAt(null, 'heartrate', 100)).toEqual({ state: 'none' });
  });

  it('tells a pause apart on time, and skips it on moving time', () => {
    const paused: ActivityStream = {
      time: [0, 10, 20, 320, 330],
      heartrate: [100, 110, 120, 90, 100],
      timerPaused: [0, 0, 1, 0, 0],
    };
    const byTime = compareStreams(paused, everySecond, RUN, 'time');
    expect(readingAt(byTime.a, 'heartrate', 100)).toEqual({ state: 'paused' });
    expect(value(readingAt(byTime.a, 'heartrate', 325))).toBe(95);

    const byMoving = compareStreams(paused, everySecond, RUN, 'moving');
    expect(value(readingAt(byMoving.a, 'heartrate', 15))).toBe(115);
    // Right after the pause: the sample the timer resumed on
    expect(value(readingAt(byMoving.a, 'heartrate', 20))).toBe(90);
    expect(value(readingAt(byMoving.a, 'heartrate', 25))).toBe(95);
    expect(byMoving.domain).toEqual([0, 600]);
  });

  it('tells pauses only on elapsed time', () => {
    // Distance kept counting while the timer was paused
    const paused: ActivityStream = {
      time: [0, 10, 20, 320, 330],
      distance: [0, 30, 60, 90, 120],
      heartrate: [100, 110, 120, 90, 100],
      timerPaused: [0, 0, 1, 0, 0],
    };
    const byDistance = compareStreams(paused, everySecond, RUN, 'distance');
    expect(value(readingAt(byDistance.a, 'heartrate', 75))).toBe(105);
  });

  it('answers with the nearer sample next to a dropout', () => {
    const dropout: ActivityStream = {
      time: [0, 10, 20, 30],
      heartrate: [100, 110, 0, 130],
    };
    const series = compareStreams(dropout, undefined, RUN, 'time').a;
    expect(value(readingAt(series, 'heartrate', 12))).toBe(110);
    expect(readingAt(series, 'heartrate', 18)).toEqual({ state: 'none' });
    expect(readingAt(series, 'heartrate', 20)).toEqual({ state: 'none' });
    expect(value(readingAt(series, 'heartrate', 5))).toBe(105);
  });

  it('breaks the line at missing power, but not at 0 W', () => {
    const stream = { time: [0, 10, 20, 30], watts: [200, null, 0, 250] };
    const series = compareStreams(stream, undefined, RUN, 'time').a;
    expect(series?.values.power).toEqual([200, null, 0, 250]);
  });

  it('breaks the line and skips interpolation at a non-finite reading', () => {
    const stream = { time: [0, 10, 20], watts: [200, NaN, 250] };
    const series = compareStreams(stream, undefined, RUN, 'time').a;
    expect(series?.values.power).toEqual([200, null, 250]);
    expect(value(readingAt(series, 'power', 2))).toBe(200);
    expect(value(readingAt(series, 'power', 8))).toBe('none');
  });
});

describe('trackExtent', () => {
  it('puts both activities on one scale', () => {
    const comparison = compareStreams(everySecond, everyFive, RUN, 'time');
    const [min, max] = trackExtent(comparison, 'heartrate')!;
    // 120 to 155 bpm, padded by 5%
    expect(min).toBeCloseTo(120 - 1.75);
    expect(max).toBeCloseTo(155 + 1.75);
    expect(trackExtent(comparison, 'altitude')).toBeNull();
  });

  it('keeps left/right balance on its own scale, whatever the extremes', () => {
    const ride: ActivityStream = {
      time: [0, 1, 2],
      leftRightBalance: [0, 48, 100],
    };
    const bike = SPORT_TYPE.CYCLING;
    expect(
      trackExtent(
        compareStreams(ride, undefined, bike, 'time'),
        'leftRightBalance',
      ),
    ).toEqual([30, 70]);
    expect(
      trackExtent(
        compareStreams(everyFive, undefined, bike, 'time'),
        'leftRightBalance',
      ),
    ).toBeNull();
  });
});
