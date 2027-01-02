import { ActivityStream } from '@openathlete/shared';

import { computeRecords } from './record';

describe('elevation gain record integrity', () => {
  const time = Array.from({ length: 201 }, (_, i) => i);
  const stream = {
    time,
    distance: time.map((i) => i * 10),
    watts: time.map(() => 170),
    heartrate: time.map(() => 130),
  };

  it('uses a continuous altitude series on a virtual ride without GPS', () => {
    const altitude = time.map((i) => -50 + i);

    const records = computeRecords({ ...stream, altitude }, 'VIRTUAL_RIDE');

    expect(records).toContainEqual(
      expect.objectContaining({
        type: 'ELEVATION_GAIN',
        distance: 1500,
        value: 150,
      }),
    );
  });

  it('rejects windows over both edges of an altitude spike and keeps valid windows', () => {
    const altitude = time.map((i) => (i === 100 ? i + 9700 : i));

    const records = computeRecords({ ...stream, altitude }, 'VIRTUAL_RIDE');
    const elevation = records.filter(
      (record) => record.type === 'ELEVATION_GAIN',
    );

    expect(elevation).toContainEqual(
      expect.objectContaining({ distance: 800, value: 80 }),
    );
    expect(elevation.some((record) => record.distance === 1000)).toBe(false);
    expect(
      elevation.every(
        (record) => record.endDuration! < 100 || record.startDuration! > 100,
      ),
    ).toBe(true);
    expect(
      records.filter((record) => record.type !== 'ELEVATION_GAIN'),
    ).toEqual(computeRecords(stream, 'VIRTUAL_RIDE'));
  });

  it('resumes collecting gain after an isolated missing altitude sample', () => {
    const altitude = time.map((i) => (i === 10 ? NaN : i));

    const records = computeRecords({ ...stream, altitude }, 'VIRTUAL_RIDE');

    expect(records).toContainEqual(
      expect.objectContaining({
        type: 'ELEVATION_GAIN',
        distance: 1500,
        value: 150,
        startDuration: 11,
      }),
    );
  });
});

describe('records over a sensor gap (#423)', () => {
  const time = Array.from({ length: 1801 }, (_, i) => i);
  const gap = (i: number) => i >= 600 && i < 900;
  const records = (stream: ActivityStream) =>
    computeRecords(
      { time, distance: time.map((i) => i * 3), ...stream },
      'TRAIL_RUNNING',
    );

  it('reads no climb from sea level out of missing altitude', () => {
    const altitude = time.map((i) => (gap(i) ? null : 1000 + i * 0.1));
    const climbs = computeRecords(
      {
        time,
        altitude,
        distance: time.map((i) => i * 10),
        watts: time.map(() => 170),
        heartrate: time.map(() => 130),
      },
      'VIRTUAL_RIDE',
    ).filter(({ type }) => type === 'ELEVATION_GAIN');
    expect(climbs.length).toBeGreaterThan(0);
    for (const climb of climbs) {
      expect(climb.value).toBeLessThanOrEqual(climb.distance! / 100 + 0.5);
      // None across the gap
      expect(climb.endDuration! < 600 || climb.startDuration! >= 900).toBe(
        true,
      );
    }
  });

  it('reads climbing speed over missing altitude as over a recording gap', () => {
    const altitude = time.map((i) => 1000 + i * 0.1);
    const speeds = (stream: ActivityStream) =>
      computeRecords(stream, 'TRAIL_RUNNING').filter(
        ({ type }) => type === 'VERTICAL_SPEED',
      );
    const distance = time.map((i) => i * 3);
    const missing = speeds({
      time,
      distance,
      altitude: altitude.map((a, i) => (gap(i) ? null : a)),
    });
    const recorded = <T>(values: T[]) => values.filter((_, i) => !gap(i));
    expect(missing.length).toBeGreaterThan(0);
    expect(missing).toEqual(
      speeds({
        time: recorded(time),
        distance: recorded(distance),
        altitude: recorded(altitude),
      }),
    );
    // 0.1 m/s is 360 m/h; nothing read against 0 m
    for (const { value } of missing) expect(value).toBeLessThan(400);
  });

  it('never raises a heart rate record', () => {
    const heartrate = time.map((i) => (i < 600 ? 140 : 160));
    const best = (values: (number | null)[]) =>
      new Map(
        records({ heartrate: values })
          .filter(({ type }) => type === 'HEARTRATE')
          .map(({ duration, value }) => [duration, value]),
      );
    const whole = best(heartrate);
    const dropout = best(heartrate.map((hr, i) => (gap(i) ? null : hr)));
    expect(dropout.size).toBeGreaterThan(0);
    for (const [duration, value] of dropout)
      expect(value).toBeLessThanOrEqual(whole.get(duration)!);
  });
});
