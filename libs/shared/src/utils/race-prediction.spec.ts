import { describe, expect, it } from 'vitest';

import type { BestRecordDto } from '../types/dtos/core/records.dto';
import { RECORD_TYPE } from '../types/misc/core/record-type.enum';
import {
  coherenceAnchors,
  missingDistances,
  predictionAnchor,
  racePredictions,
  recordCoherence,
} from './race-prediction';

const record = (distance: number, value: number): BestRecordDto => ({
  recordId: distance,
  type: RECORD_TYPE.SPEED,
  distance,
  duration: null,
  value,
  date: new Date(),
  eventId: null,
  activityName: null,
});

describe('recordCoherence', () => {
  it('draws what an anchor implies, around 1.06', () => {
    const points = recordCoherence([record(5000, 1200)], 5000);
    const ten = points.find(({ distance }) => distance === 10000)!;
    expect(ten.expected).toBeCloseTo(((1200 * 2 ** 1.06) / 10000) * 1000, 3);
    expect(ten.fast).toBeLessThan(ten.expected);
    expect(ten.slow).toBeGreaterThan(ten.expected);
    expect(ten.actual).toBeNull();
  });

  it('opens the slow edge on the marathon', () => {
    const points = recordCoherence([record(5000, 1200)], 5000);
    const half = points.find(({ distance }) => distance === 21097.5)!;
    const marathon = points.at(-1)!;
    expect(marathon.slow / marathon.expected).toBeGreaterThan(
      half.slow / half.expected,
    );
  });

  it('has nothing without its anchor', () => {
    expect(recordCoherence([record(5000, 1200)], 10000)).toEqual([]);
  });
});

describe('coherenceAnchors', () => {
  it('lists the distances below the half, shortest first', () => {
    expect(
      coherenceAnchors([
        record(21097.5, 5700),
        record(5000, 1200),
        record(1000, 200),
        record(3000, 700),
      ]),
    ).toEqual([1000, 3000, 5000]);
  });

  it('has none from the half up', () => {
    expect(coherenceAnchors([record(42195, 12000)])).toEqual([]);
  });
});

describe('missingDistances', () => {
  it('names the distances not run', () => {
    const missing = missingDistances([record(1000, 200), record(5000, 1200)]);
    expect(missing).toContain(10000);
    expect(missing).not.toContain(5000);
  });
});

describe('racePredictions', () => {
  it('gives a range for longer races only, wider on the marathon', () => {
    const { anchor, races } = racePredictions([record(5000, 1200)])!;
    expect(anchor).toBe(5000);
    expect(races.map(({ distance }) => distance)).toEqual([
      10000, 21097.5, 42195,
    ]);
    const spread = ({ fast, slow }: (typeof races)[number]) => slow / fast;
    expect(spread(races[2])).toBeGreaterThan(spread(races[1]));
  });

  it('needs a best over a meaningful distance', () => {
    expect(racePredictions([record(1000, 200)])).toBeNull();
  });

  it('carries the exponents of each range', () => {
    const { races } = racePredictions([record(10000, 2500)])!;
    expect(
      races.map(({ distance, fastExponent, slowExponent }) => [
        distance,
        fastExponent,
        slowExponent,
      ]),
    ).toEqual([
      [21097.5, 1.04, 1.08],
      [42195, 1.07, 1.15],
    ]);
  });
});

describe('predictionAnchor', () => {
  it('takes the 5 km, else the 10 km, else the 3 km', () => {
    const three = record(3000, 700);
    const five = record(5000, 1200);
    const ten = record(10000, 2500);
    expect(predictionAnchor([three, ten, five])?.distance).toBe(5000);
    expect(predictionAnchor([three, ten])?.distance).toBe(10000);
    expect(predictionAnchor([three])?.distance).toBe(3000);
    expect(predictionAnchor([record(1500, 300)])).toBeNull();
  });
});
