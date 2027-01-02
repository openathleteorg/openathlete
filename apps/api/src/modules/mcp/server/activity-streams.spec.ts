import { ActivityStream } from '@openathlete/shared';

import { MAX_STREAM_POINTS, averageStreams } from './activity-streams';

/** One sample a second for `seconds`, heart rate given by `hr(second)` */
function everySecond(
  seconds: number,
  hr: (second: number) => number,
): ActivityStream {
  const time = Array.from({ length: seconds + 1 }, (_, i) => i);
  return {
    time,
    heartrate: time.map(hr),
    altitude: time.map((s) => 200 + s / 10),
    distance: time.map((s) => s * 3),
    cadence: time.map(() => 80),
  };
}

describe('averageStreams', () => {
  it('averages the power measured, not the gaps', () => {
    const stream = everySecond(60, () => 120);
    const result = averageStreams(
      {
        ...stream,
        watts: stream.time!.map((s) => (s >= 10 && s < 20 ? null : 200)),
      },
      { intervalSeconds: 30 },
    );
    expect(result?.watts).toEqual([200, 200]);
  });

  it('averages each channel over the interval', () => {
    const result = averageStreams(
      everySecond(60, (s) => (s < 30 ? 120 : 150)),
      { intervalSeconds: 30 },
    );

    expect(result).toMatchObject({
      intervalSeconds: 30,
      fromSeconds: 0,
      toSeconds: 60,
      t: [0, 30],
      heartrate: [120, 150],
      cadence: [80, 80],
    });
    expect(result?.altitude?.[0]).toBeCloseTo(201.45);
    // The distance at the end of each interval, the speed between samples
    expect(result?.distance).toEqual([90, 180]);
    expect(result?.speed).toEqual([3, 3]);
  });

  it('weighs each sample by the time it holds', () => {
    // 100 bpm held 9 s, then 190 bpm held 1 s: a plain mean would say 145
    const result = averageStreams(
      { time: [0, 9, 10], heartrate: [100, 190, 190] },
      { intervalSeconds: 10 },
    );

    expect(result?.heartrate?.[0]).toBeCloseTo(109);
  });

  it('spreads a long sample over the intervals it covers when zoomed in', () => {
    const result = averageStreams(
      { time: [0, 5, 10], heartrate: [130, 140, 140] },
      { intervalSeconds: 1 },
    );

    expect(result?.heartrate).toEqual([
      130, 130, 130, 130, 130, 140, 140, 140, 140, 140,
    ]);
  });

  it('keeps a window only, in seconds from the start', () => {
    const result = averageStreams(
      everySecond(600, (s) => 100 + Math.floor(s / 60)),
      { intervalSeconds: 60, fromSeconds: 120, toSeconds: 300 },
    );

    expect(result).toMatchObject({
      fromSeconds: 120,
      toSeconds: 300,
      t: [120, 180, 240],
      heartrate: [102, 103, 104],
    });
  });

  it('counts a timer pause for nothing, and nulls an interval spent stopped', () => {
    const stream: ActivityStream = {
      time: [0, 10, 20, 30, 40],
      heartrate: [140, 60, 60, 140, 140],
      timerPaused: [0, 1, 1, 0, 0],
    };

    const result = averageStreams(stream, { intervalSeconds: 10 });

    expect(result?.heartrate).toEqual([140, null, null, 140]);
  });

  it('leaves out a sensor that dropped, rather than counting zero', () => {
    const result = averageStreams(
      { time: [0, 10, 20, 30], heartrate: [150, 0, 0, 150] },
      { intervalSeconds: 10 },
    );

    expect(result?.heartrate).toEqual([150, null, null]);
  });

  it('averages the heart rate and altitude measured, null through a dropout', () => {
    const result = averageStreams(
      {
        time: [0, 5, 10, 20, 30],
        heartrate: [150, null, null, null, 150],
        altitude: [500, null, null, null, 510],
      },
      { intervalSeconds: 10 },
    );

    expect(result?.heartrate).toEqual([150, null, null]);
    expect(result?.altitude).toEqual([500, null, null]);
  });

  it('averages ground contact time over the samples that hold one, null through a long walk', () => {
    const result = averageStreams(
      {
        time: [0, 60, 120, 180, 240, 300, 360],
        // Runs 2 min, walks 3 min, runs again
        stanceTime: [270, 290, null, null, null, 300, 300],
      },
      { intervalSeconds: 90 },
    );

    // 270 held 60 s and 290 held 30 s, then 290 for the 30 s before the walk
    expect(result?.stanceTime?.[0]).toBeCloseTo(276.67);
    expect(result?.stanceTime?.slice(1)).toEqual([290, null, 300]);
  });

  it.each([
    'verticalOscillation',
    'verticalRatio',
    'stepLength',
    'respiration',
  ] as const)('skips the nulls of %s rather than counting zero', (channel) => {
    const result = averageStreams(
      {
        time: [0, 10, 20, 30, 40, 50, 60],
        [channel]: [80, null, null, null, 90, 90, 90],
      },
      { intervalSeconds: 20 },
    );

    expect(result?.[channel]).toEqual([80, null, 90]);
  });

  it('widens the interval to stay under the point cap, and says so', () => {
    // 6 hours at 1 s would be 21,600 points
    const result = averageStreams(
      everySecond(21600, () => 130),
      { intervalSeconds: 1 },
    );

    expect(result?.intervalSeconds).toBe(11);
    expect(result?.t.length).toBeLessThanOrEqual(MAX_STREAM_POINTS);
    expect(result?.heartrate?.every((v) => v === 130)).toBe(true);
  });

  it('returns only the channels asked for, and only those recorded', () => {
    const result = averageStreams(
      everySecond(60, () => 130),
      { intervalSeconds: 30, channels: ['heartrate', 'watts'] },
    );

    expect(result).toEqual({
      intervalSeconds: 30,
      fromSeconds: 0,
      toSeconds: 60,
      t: [0, 30],
      heartrate: [130, 130],
    });
  });

  it('prefers the speed the device recorded', () => {
    const result = averageStreams(
      {
        time: [0, 10, 20],
        distance: [0, 50, 100],
        speed: [2, null, 2],
      },
      { intervalSeconds: 10, channels: ['speed'] },
    );

    expect(result?.speed).toEqual([2, null]);
  });

  it('has nothing to average without a time stream', () => {
    expect(averageStreams({ heartrate: [120] }, { intervalSeconds: 30 })).toBe(
      null,
    );
  });

  describe('position', () => {
    const seconds = (n: number) => Array.from({ length: n + 1 }, (_, i) => i);
    // East for 10 s, then north: a mean through the corner would leave the road
    const corner = (s: number): [number, number] =>
      s <= 10 ? [46, 4 + s * 1e-4] : [46 + (s - 10) * 1e-4, 4.001];

    it('keeps the point recorded nearest the middle of each interval, only when asked', () => {
      const stream: ActivityStream = {
        time: seconds(20),
        latlng: seconds(20).map(corner),
      };

      expect(
        averageStreams(stream, { intervalSeconds: 10, position: true })
          ?.position,
      ).toEqual([corner(5), corner(15)]);
      expect(
        averageStreams(stream, { intervalSeconds: 10 }),
      ).not.toHaveProperty('position');
    });

    it('picks the nearest sample of a watch that records every few seconds', () => {
      const time = [0, 7, 14, 21, 28];
      const result = averageStreams(
        { time, latlng: time.map(corner) },
        { intervalSeconds: 10, position: true },
      );

      // Middles at 5, 15 and 24 s
      expect(result?.position).toEqual([corner(7), corner(14), corner(21)]);
    });

    it('is null where the signal is lost or the timer paused', () => {
      const time = seconds(40);
      const result = averageStreams(
        {
          time,
          // Compression blanks the points without a fix
          latlng: time.map((s) => (s >= 10 && s < 20 ? [] : corner(s))),
          timerPaused: time.map((s) => (s >= 20 && s < 30 ? 1 : 0)),
        },
        { intervalSeconds: 10, position: true },
      );

      expect(result?.position).toEqual([corner(5), null, null, corner(35)]);
    });

    it('is left out of an activity recorded without GPS', () => {
      const indoor = everySecond(60, () => 130);
      expect(
        averageStreams(indoor, { intervalSeconds: 30, position: true }),
      ).not.toHaveProperty('position');
      expect(
        averageStreams(
          { ...indoor, latlng: indoor.time?.map(() => []) },
          { intervalSeconds: 30, position: true },
        ),
      ).not.toHaveProperty('position');
    });
  });
});
