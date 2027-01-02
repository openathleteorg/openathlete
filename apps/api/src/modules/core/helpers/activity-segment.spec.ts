import { calculateSegmentMetrics } from './activity-segment';

describe('calculateSegmentMetrics', () => {
  // A watch on smart recording: one sample every few seconds, none exactly
  // on the lap's edges. 4 m/s, then a 2 m/s recovery from 62 s on.
  const time = [0, 7, 15, 22, 30, 37, 45, 52, 60, 68, 75, 83, 90];
  const at = (t: number) => (t <= 62 ? 4 * t : 248 + 2 * (t - 62));
  const stream = { time, distance: time.map(at) };

  it('counts a lap up to its end, not to its last sample', () => {
    const lap = calculateSegmentMetrics(stream, 18, 58);
    expect(lap.moving_time).toBe(40);
    expect(lap.distance).toBeCloseTo(160, 0);
    expect(lap.average_speed).toBeCloseTo(4, 2);
  });

  it('splits an activity into laps that add up to it', () => {
    const laps = [
      calculateSegmentMetrics(stream, 0, 33),
      calculateSegmentMetrics(stream, 33, 71),
      calculateSegmentMetrics(stream, 71, 90),
    ];
    const sum = (key: 'distance' | 'moving_time') =>
      laps.reduce((total, lap) => total + (lap[key] ?? 0), 0);
    expect(sum('distance')).toBeCloseTo(at(90), 0);
    expect(sum('moving_time')).toBe(90);
  });

  it('gives the pace of the distance over the time, however samples fall', () => {
    // 10 s at 5 m/s in ten samples, then 30 s at 1 m/s in one
    const uneven = {
      time: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 40],
      distance: [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 80],
    };
    expect(calculateSegmentMetrics(uneven, 0, 40).average_speed).toBe(2);
  });

  it("keeps the device's own totals", () => {
    const lap = calculateSegmentMetrics(stream, 18, 58, {
      distance: 500,
      movingTime: 107.7,
    });
    expect(lap).toMatchObject({
      distance: 500,
      moving_time: 108,
      average_speed: 4.643,
    });
  });

  it('leaves gaps out of the heart rate', () => {
    expect(
      calculateSegmentMetrics(
        { time: [0, 1, 2, 3], heartrate: [150, 0, 0, 160] },
        0,
        4,
      ).average_heartrate,
    ).toBe(155);
  });

  it('skips missing heart rate and altitude (null)', () => {
    const lap = calculateSegmentMetrics(
      {
        time: [0, 1, 2, 3],
        heartrate: [150, null, null, 160],
        altitude: [500, null, null, 506],
      },
      0,
      4,
    );
    expect(lap.average_heartrate).toBe(155);
    expect(lap.max_heartrate).toBe(160);
    // Not a climb from sea level
    expect(lap.elevation_gain).toBe(6);
  });

  it('weighs power by time without shifting it past a missing sample', () => {
    const power = calculateSegmentMetrics(
      { time: [0, 10, 20, 50], watts: [100, null, 300, 300] } as never,
      0,
      51,
    );
    // 10 s at 100 W and 30 s at 300 W; the gap weighs nothing
    expect(power.weighted_average_watts).toBe(250);
  });
});
