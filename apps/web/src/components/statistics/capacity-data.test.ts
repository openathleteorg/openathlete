import { unitsFor } from '@/utils/units';
import { describe, expect, it } from 'vitest';

import { SPORT_TYPE } from '@openathlete/shared';

import {
  ProfileFigure,
  climbAt,
  descentAt,
  formatOutput,
  longDrift,
  progress,
  referenceOutput,
  strongestChanges,
} from './capacity-data';

describe('formatOutput', () => {
  it('reads as a pace for a runner, a speed for a rider, watts with power', () => {
    const units = unitsFor('METRIC');
    expect(formatOutput(12, false, SPORT_TYPE.RUNNING, units)).toMatch(
      /^5:00 /,
    );
    expect(formatOutput(30, false, SPORT_TYPE.CYCLING, units)).toMatch(/^30/);
    expect(formatOutput(200, true, SPORT_TYPE.CYCLING, units)).toBe('200 W');
  });
});

const bin = (at: number, median: number, count = 3) => ({
  bin: at,
  low: median - 10,
  median,
  high: median + 10,
  count,
});
const figure = (
  axis: ProfileFigure['axis'],
  current: number | null,
  previous: number | null,
  higherIsBetter = true,
): ProfileFigure => ({ axis, current, previous, higherIsBetter });

describe('slope figures', () => {
  const terrain = {
    bins: [bin(9, 500), bin(11, 600), bin(-12, 900)],
    classes: [],
  };

  it('reads the nearest slope within two percent', () => {
    expect(climbAt(terrain)).toBe(500);
    expect(descentAt(terrain)).toBe(900);
  });

  it('has nothing without a slope close enough', () => {
    expect(climbAt({ bins: [bin(4, 300)], classes: [] })).toBeNull();
    expect(climbAt(undefined)).toBeNull();
  });
});

describe('longDrift', () => {
  it('reads the longest class of the output, not of the heart rate', () => {
    expect(
      longDrift({
        outings: [],
        series: [
          {
            kind: 'DRIFT_HEARTRATE',
            classes: [{ fromHours: 1, ...bin(0, 9) }],
          },
          {
            kind: 'DRIFT_PACE',
            classes: [
              { fromHours: 1, ...bin(0, 2) },
              { fromHours: 2, ...bin(0, 5) },
            ],
          },
        ],
      }),
    ).toBe(5);
  });
});

describe('referenceOutput', () => {
  it('prefers a band both periods share, over a busier one', () => {
    expect(
      referenceOutput(
        { unit: 'speed', bins: [bin(10, 150, 9), bin(11, 155, 4)] },
        { unit: 'speed', bins: [bin(11, 160, 4)] },
      ),
    ).toEqual({ bin: 11, current: 155, previous: 160 });
  });
});

describe('progress', () => {
  it('is positive when the figure gets better, whichever its direction', () => {
    expect(progress(figure('climb', 110, 100))).toBeCloseTo(10);
    expect(progress(figure('cost', 145, 150, false))).toBeCloseTo(3.33, 1);
  });

  it('needs both periods', () => {
    expect(progress(figure('climb', 110, null))).toBeNull();
  });
});

describe('strongestChanges', () => {
  it('names the best and the worst', () => {
    const { best, worst } = strongestChanges([
      figure('climb', 110, 100),
      figure('descent', 90, 100),
      figure('critical', 101, 100),
    ]);
    expect(best?.axis).toBe('climb');
    expect(worst?.axis).toBe('descent');
  });

  it('calls nothing a weakness when everything rises', () => {
    expect(strongestChanges([figure('climb', 110, 100)]).worst).toBeNull();
  });

  it('leaves drift out: a change from 1% to 2% is not a doubling', () => {
    expect(
      strongestChanges([figure('durability', 2, 1, false)]).worst,
    ).toBeNull();
  });
});
