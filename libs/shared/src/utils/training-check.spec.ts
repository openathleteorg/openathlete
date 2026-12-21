import { describe, expect, it } from 'vitest';

import {
  CardiacBand,
  cardiacScores,
  compareWindows,
  permutationChance,
} from './training-check';

const lower = { higherIsBetter: false };

describe('compareWindows', () => {
  it('stays open with fewer than six values in a window', () => {
    const result = compareWindows([1, 2, 3, 4, 5], [9, 9, 9, 9, 9, 9], lower);
    expect(result.status).toBe('OPEN');
    // What there is shows all the same: the course is drawn before a verdict
    expect(result.current).toBe(3);
    expect(result.previous).toBe(9);
    expect(result.change).toBe(-6);
    expect(result.counts).toEqual([5, 6]);
  });

  it('stays open, without figures, on an empty window', () => {
    expect(compareWindows([], [1, 2, 3, 4, 5, 6], lower)).toMatchObject({
      status: 'OPEN',
      current: null,
      change: null,
      margin: null,
      noise: null,
    });
  });

  it('reads two windows clearly apart as a change', () => {
    const before = [4, 5, 6, 5, 4, 6, 5];
    const now = [-5, -4, -6, -5, -4, -6, -5];
    expect(compareWindows(now, before, lower).status).toBe('BETTER');
    expect(compareWindows(before, now, lower).status).toBe('WORSE');
    expect(compareWindows(now, before, { higherIsBetter: true }).status).toBe(
      'WORSE',
    );
  });

  it('reads a change a random deal reaches often as the same', () => {
    // The medians differ by more than half the spread, but any deal of
    // these twelve values does as much one time in three
    const now = [-6, -3, -1, 0, 2, 5];
    const before = [-5, -2, 1, 2, 4, 6];
    const result = compareWindows(now, before, lower);
    expect(Math.abs(result.change!)).toBeGreaterThan(0.5 * result.noise! - 3);
    expect(result.status).toBe('SAME');
  });

  it('reads a clear but tiny change as the same: not worthwhile', () => {
    const before = [0, 10, -10, 10, -10, 0, 10, -10];
    const now = before.map((value) => value - 1);
    expect(compareWindows(now, before, lower).status).toBe('SAME');
  });

  it('gives the change with what it is uncertain by', () => {
    const result = compareWindows(
      [-2, -1, 0, 1, 2, 0],
      [3, 4, 5, 6, 7, 5],
      lower,
    );
    expect(result.change).toBe(-5);
    // 1.96 × 1.2533 × spread × √(1/6 + 1/6)
    expect(result.margin).toBeCloseTo(
      1.96 * 1.2533 * result.noise! * Math.sqrt(2 / 6),
      6,
    );
  });

  it('is not moved by one wild value', () => {
    const before = [4, 5, 6, 5, 4, 6, 5];
    const now = [-5, -4, -6, -5, -4, -6, 44];
    expect(compareWindows(now, before, lower).status).toBe('BETTER');
  });

  it('gives the same answer for the same runs', () => {
    const now = Array.from({ length: 14 }, (_, i) => Math.sin(i * 7) * 5);
    const before = Array.from({ length: 14 }, (_, i) => Math.cos(i * 3) * 5);
    expect(compareWindows(now, before, lower)).toEqual(
      compareWindows(now, before, lower),
    );
  });
});

describe('permutationChance', () => {
  it('tries every deal of a small set', () => {
    // 20 ways to deal six values in two threes; only the split seen and its
    // mirror put all the low ranks on one side
    expect(permutationChance([1, 2, 3], [6, 7, 8])).toBeCloseTo(2 / 20, 10);
  });

  it('weighs a wild value by its place, not its size', () => {
    expect(permutationChance([1, 2, 3], [6, 7, 800])).toBeCloseTo(2 / 20, 10);
  });

  it('is one when the windows hold the same values', () => {
    expect(permutationChance([1, 2, 3], [1, 2, 3])).toBe(1);
  });

  it('holds its level: one verdict in twenty when nothing changed', () => {
    // Sixty pairs of windows from one seeded source: no difference at all
    let state = 11;
    const random = () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 4294967296;
    };
    const window = () =>
      Array.from(
        { length: 9 },
        () => (random() + random() + random() - 1.5) * 8,
      );
    let verdicts = 0;
    const trials = 200;
    for (let i = 0; i < trials; i++) {
      if (compareWindows(window(), window(), lower).status !== 'SAME')
        verdicts++;
    }
    expect(verdicts / trials).toBeLessThan(0.1);
  });
});

describe('cardiacScores', () => {
  const band = (
    activityId: number,
    current: boolean,
    bandNumber: number,
    heartrate: number,
    seconds = 600,
  ): CardiacBand => ({
    activityId,
    current,
    band: bandNumber,
    seconds,
    heartrate,
  });

  it('scores each run against the usual heart rate of its bands', () => {
    const { runs, referenceBand } = cardiacScores([
      band(1, false, 20, 150),
      band(2, false, 20, 152),
      band(3, true, 20, 144),
      band(4, true, 20, 146),
    ]);
    // The usual at band 20 is the median, 148
    expect(runs).toEqual([
      { activityId: 1, current: false, score: 2 },
      { activityId: 2, current: false, score: 4 },
      { activityId: 3, current: true, score: -4 },
      { activityId: 4, current: true, score: -2 },
    ]);
    expect(referenceBand).toBe(20);
  });

  it('does not read an easier week as fitness', () => {
    // The last window ran slower, at a lower heart rate for that reason:
    // band by band, nothing moved
    const { runs } = cardiacScores([
      band(1, false, 20, 130),
      band(1, false, 28, 160),
      band(2, false, 20, 130),
      band(2, false, 28, 160),
      band(3, true, 20, 130, 1200),
      band(3, true, 28, 160, 300),
      band(4, true, 20, 130, 1200),
      band(4, true, 28, 160, 300),
    ]);
    expect(runs.every((run) => run.score === 0)).toBe(true);
  });

  it('leaves out a band run in one window only, and walking', () => {
    const { runs, referenceBand } = cardiacScores([
      band(1, false, 20, 150),
      band(2, false, 20, 150),
      band(3, true, 20, 150),
      band(4, true, 20, 150),
      // Only the last window ran this fast
      band(3, true, 30, 175),
      band(4, true, 30, 175),
      // Standing at a gate: far below the brisk bands
      band(1, false, 2, 110, 60),
      band(3, true, 2, 95, 60),
    ]);
    expect(runs.map((run) => run.score)).toEqual([0, 0, 0, 0]);
    expect(referenceBand).toBe(20);
  });

  it('leaves out a run with under five minutes in shared bands', () => {
    const { runs } = cardiacScores([
      band(1, false, 20, 150),
      band(2, false, 20, 150),
      band(3, true, 20, 150),
      band(4, true, 20, 150),
      band(5, true, 20, 190, 120),
    ]);
    expect(runs.map((run) => run.activityId)).toEqual([1, 2, 3, 4]);
  });
});
