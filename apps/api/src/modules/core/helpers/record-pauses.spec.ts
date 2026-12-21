import { computeRecords } from './record';

describe('records around FIT timer pauses', () => {
  it('keeps real efforts when a device omits a resume event', () => {
    // Shape of the reported FIT: a stop, an initial recording gap,
    // then regular advancing samples inside the stop until another start.
    const time = [0, 1, ...Array.from({ length: 81 }, (_, i) => 40 + i)];
    const stream = {
      time,
      distance: time.map((t) => Math.max(0, t - 40) * 10),
      altitude: time.map((t) => Math.max(0, t - 40)),
      watts: time.map(() => 200),
      heartrate: time.map(() => 150),
    };
    const timerPaused = time.map((t) => (t >= 1 && t < 100 ? 1 : 0));
    expect(computeRecords({ ...stream, timerPaused }, 'VIRTUAL_RIDE')).toEqual(
      computeRecords(stream, 'VIRTUAL_RIDE'),
    );
  });

  it('excludes a distance jump with implausible speed from speed and climbing only', () => {
    const time = [0, 10, 20, 30, 40, 50, 80, 90, 100, 110, 120, 130];
    const distance = [
      0, 100, 200, 300, 400, 500, 2500, 2600, 2700, 2800, 2900, 3000,
    ];
    const timerPaused = time.map((t) => (t === 50 ? 1 : 0));
    const stream = {
      time,
      distance,
      altitude: time.map((t) => t),
      watts: time.map(() => 200),
      heartrate: time.map(() => 120),
    };
    const records = computeRecords({ ...stream, timerPaused }, 'VIRTUAL_RIDE');
    const unaffected = (r: (typeof records)[number]) =>
      r.type === 'POWER' || r.type === 'HEARTRATE';
    expect(records.filter(unaffected)).toEqual(
      computeRecords(stream, 'VIRTUAL_RIDE').filter(unaffected),
    );
    expect(records).toContainEqual(
      expect.objectContaining({ type: 'SPEED', distance: 400, value: 40 }),
    );
    expect(records).toContainEqual(
      expect.objectContaining({
        type: 'ELEVATION_GAIN',
        distance: 400,
        value: 40,
      }),
    );
    expect(
      records
        .filter((r) => !unaffected(r))
        .every((r) => r.endDuration! <= 50 || r.startDuration! >= 80),
    ).toBe(true);
  });

  it('leaves running records unchanged even when a paused jump equals a known race distance', () => {
    const time = [0, 10, 20, 30, 40, 50, 80, 90, 100, 110, 120, 130];
    const distance = [
      0, 50, 100, 150, 200, 250, 1050, 1100, 1150, 1200, 1250, 1300,
    ];
    const stream = {
      time,
      distance,
      altitude: time.map((t) => t / 10),
      latlng: distance.map((d) => [45 + d / 111000, 5]),
    };
    const baseline = computeRecords(stream, 'RUNNING');
    expect(baseline.some((record) => record.type === 'SPEED')).toBe(true);
    expect(
      computeRecords(
        { ...stream, timerPaused: time.map((t) => (t === 50 ? 1 : 0)) },
        'RUNNING',
      ),
    ).toEqual(baseline);
  });

  it.each([0, 500])(
    'keeps an ordinary pause with %i metres of movement',
    (movement) => {
      const time = [0, 10, 20, 30, 40, 50, 170, 180, 190, 200, 210, 220];
      const distance = [
        0,
        100,
        200,
        300,
        400,
        500,
        ...Array.from({ length: 6 }, (_, i) => 500 + movement + i * 100),
      ];
      const timerPaused = time.map((t) => (t === 50 ? 1 : 0));
      const stream = { time, distance, altitude: time.map((t) => t / 10) };
      expect(
        computeRecords({ ...stream, timerPaused }, 'VIRTUAL_RIDE'),
      ).toEqual(computeRecords(stream, 'VIRTUAL_RIDE'));
    },
  );

  it('ignores a GPS relocation when the recorded distance stays stationary', () => {
    const stream = {
      time: [0, 50, 170, 220],
      distance: [0, 500, 500, 1000],
      altitude: [0, 10, 10, 20],
      latlng: [
        [45, 5],
        [45.001, 5],
        [46, 5],
        [46.001, 5],
      ],
    };
    expect(
      computeRecords({ ...stream, timerPaused: [0, 1, 0, 0] }, 'VIRTUAL_RIDE'),
    ).toEqual(computeRecords(stream, 'VIRTUAL_RIDE'));
  });
});
