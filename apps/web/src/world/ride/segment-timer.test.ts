import { describe, expect, it } from 'vitest';

import type { RouteSegment } from '../island/segments';
import { formatSegmentTime } from '../ui/progress/segment-name';
import { SegmentTimer, projectedTimeS, rankAmong } from './segment-timer';

const sprint = (startM: number): RouteSegment => ({
  segment: {
    id: `sprint:road:f:0`,
    kind: 'sprint',
    place: 'Port-Azur',
    summit: false,
    lengthM: 300,
    gainM: 0,
    grade: 0,
    on: { road: 'road', reverse: false, fromM: 0, toM: 300 },
  },
  startM,
  endM: startM + 300,
});

/** Rides at a steady speed in frames of `dt`: the finishes */
function ride(
  timer: SegmentTimer,
  to: number,
  speed: number,
  powerW: number,
  dt = 0.37,
) {
  const finishes = [];
  let d = 0;
  let t = 0;
  while (d < to) {
    const d1 = d + speed * dt;
    finishes.push(...timer.update(d, d1, t, t + dt, powerW));
    d = d1;
    t += dt;
  }
  return finishes;
}

describe('the segment timer', () => {
  it('times a segment to the crossing, whatever the frames', () => {
    for (const dt of [0.016, 0.37, 1.3]) {
      const timer = new SegmentTimer([sprint(1000)], null);
      const [finish] = ride(timer, 2000, 15, 900, dt);
      // 300 m at 15 m/s: 20 s exactly
      expect(finish.timeMs).toBe(20000);
      expect(finish.avgPowerW).toBe(900);
    }
  });

  it('comes round on every lap of a loop', () => {
    const timer = new SegmentTimer([sprint(1000)], 5000);
    const finishes = ride(timer, 16000, 10, 300);
    expect(finishes).toHaveLength(3);
    for (const finish of finishes) expect(finish.timeMs).toBe(30000);
  });

  it('says what is under way and what comes next', () => {
    const timer = new SegmentTimer([sprint(1000), sprint(3000)], null);
    expect(timer.ahead(500, 800)?.inM).toBe(500);
    expect(timer.ahead(100, 800)).toBeNull();
    ride(timer, 1100, 10, 300);
    expect(timer.current()?.placed.startM).toBe(1000);
    expect(timer.ahead(1100, 2500)?.placed.startM).toBe(3000);
  });

  it('projects the finish from the pace so far and now', () => {
    // Half done in 10 s at a steady 15 m/s: 20 s
    expect(projectedTimeS(10, 150, 300, 15)).toBeCloseTo(20, 5);
    // Speeding up to 20 m/s: sooner
    expect(projectedTimeS(10, 150, 300, 20)).toBeLessThan(20);
    expect(projectedTimeS(25, 300, 300, 0)).toBe(25);
  });

  it('ranks a time among the bests', () => {
    expect(rankAmong([20000, 21000, 25000], 19000)).toBe(1);
    expect(rankAmong([20000, 21000, 25000], 21000)).toBe(2);
    expect(rankAmong([20000, 21000, 25000], 30000)).toBe(4);
    expect(rankAmong([], 30000)).toBe(1);
  });
});

describe('segment time display', () => {
  it.each([
    [0, '0.0'],
    [59949, '59.9'],
    [59960, '1:00.0'],
    [119949, '1:59.9'],
    [119960, '2:00.0'],
    [3599960, '60:00.0'],
    [90061000, '1501:01.0'],
    [-1000, '-1:59.0'],
  ] as const)('formats %s milliseconds as %s', (ms, expected) => {
    expect(formatSegmentTime(ms)).toBe(expected);
  });

  it('keeps whole-second displays truncated', () => {
    expect(formatSegmentTime(59999, false)).toBe('59');
    expect(formatSegmentTime(119960, false)).toBe('1:59');
    expect(formatSegmentTime(-1000, false)).toBe('-1:59');
  });

  it('displays an interpolated segment finish at the minute boundary', () => {
    const timer = new SegmentTimer([sprint(100)], null);
    timer.update(0, 100, 0, 10, 200);
    const [finish] = timer.update(100, 400, 10, 129.96, 200);
    expect(finish.timeMs).toBe(119960);
    expect(formatSegmentTime(finish.timeMs)).toBe('2:00.0');
  });
});
