import { absoluteSeries, buildSleepNight, perMinute } from './sleep-night';

// 23:34 to 04:17 UTC, a night crossing midnight
const startAt = new Date('2026-12-17T23:34:00Z');
const endAt = new Date('2026-12-18T04:17:00Z');
const start = startAt.getTime() / 1000;

describe('perMinute', () => {
  it('averages the 15-second samples of each minute', () => {
    expect(
      perMinute([
        [start, 60],
        [start + 15, 62],
        [start + 30, 64],
        [start + 45, 62],
        [start + 60, 50],
      ]),
    ).toEqual([
      [start, 62],
      [start + 60, 50],
    ]);
  });

  it('drops values no heart beats at', () => {
    expect(
      perMinute([
        [start, 0],
        [start + 60, 255],
        [start + 120, 48],
      ]),
    ).toEqual([[start + 120, 48]]);
  });
});

describe('buildSleepNight', () => {
  // A hammock: quick drop, low around 1:30, gentle rise to waking up
  const hammock = Array.from({ length: (4 * 60 + 43) * 4 }, (_, i) => {
    const t = start + i * 15;
    const hours = (i * 15) / 3600;
    return [t, 48 + Math.abs(hours - 2) * 5] as [number, number];
  });

  it('keeps one value a minute, clipped to the night', () => {
    const night = buildSleepNight({
      startAt,
      endAt,
      heartRate: [[start - 600, 70], ...hammock, [start + 6 * 3600, 70]],
    });
    expect(night.heartRate).toHaveLength(283);
    expect(night.heartRate?.[0][0]).toBe(0);
    expect(night.hrCoverage).toBe(283 * 60);
  });

  it('finds the lowest heart rate and when', () => {
    const night = buildSleepNight({ startAt, endAt, heartRate: hammock });
    expect(night.hrMin).toBe(48);
    expect(night.hrMinAt).toEqual(new Date((start + 2 * 3600) * 1000));
    expect(night.hrFirstHourAvg).toBeGreaterThan(night.hrAvg ?? Infinity);
  });

  it('turns stages and HRV into offsets from the start', () => {
    const night = buildSleepNight({
      startAt,
      endAt,
      heartRate: [],
      stages: [
        [start + 600, start + 3600, 'DEEP'],
        [start - 60, start + 600, 'LIGHT'],
      ],
      hrv: [
        [start + 600, 41],
        [start + 300, 38],
      ],
    });
    expect(night.stages).toEqual([
      [0, 600, 'LIGHT'],
      [600, 3600, 'DEEP'],
    ]);
    expect(night.hrv).toEqual([
      [300, 38],
      [600, 41],
    ]);
    expect(night.heartRate).toBeNull();
    expect(night.hrMin).toBeNull();
  });

  it('reads back a stored series', () => {
    expect(absoluteSeries(startAt, [[60, 50], 'junk'])).toEqual([
      [start + 60, 50],
    ]);
  });
});
