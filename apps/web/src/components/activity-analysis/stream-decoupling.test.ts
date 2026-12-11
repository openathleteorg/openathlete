import { describe, expect, it } from 'vitest';

import {
  decouplingOutput,
  displayedEfficiencyFactor,
  rowsDecoupling,
} from './stream-decoupling';
import { ChartRow } from './tracks';

describe('decouplingOutput', () => {
  it('prefers power, then grade adjusted pace, then pace', () => {
    expect(decouplingOutput(['speed', 'power', 'heartrate'])).toBe('power');
    expect(decouplingOutput(['speed', 'gap', 'heartrate'])).toBe('gap');
    expect(decouplingOutput(['speed', 'heartrate'])).toBe('speed');
  });

  it('needs heart rate', () => {
    expect(decouplingOutput(['speed', 'power'])).toBeUndefined();
  });

  it('takes an output both activities have, so that they compare', () => {
    expect(
      decouplingOutput(
        ['power', 'speed', 'heartrate'],
        ['speed', 'gap', 'heartrate'],
      ),
    ).toBe('speed');
    expect(
      decouplingOutput(['power', 'heartrate'], ['speed', 'heartrate']),
    ).toBeUndefined();
    expect(decouplingOutput(['speed', 'heartrate'], ['speed'])).toBeUndefined();
  });
});

describe('rowsDecoupling', () => {
  // An hour at 3 m/s, one row a minute, heart rate 140 then 150
  const rows: ChartRow[] = Array.from({ length: 61 }, (_, i) => ({
    index: i,
    x: i * 60,
    time: i * 60,
    speed: 3,
    heartrate: i < 30 ? 140 : 150,
  }));

  it('reads pace against heart rate, in metres per minute per beat', () => {
    const result = rowsDecoupling(rows, 'speed', [0, 60])!;
    expect(result.percent).toBeCloseTo((1 - 140 / 150) * 100);
    expect(displayedEfficiencyFactor(result, 'speed')).toBeCloseTo(
      (3 * 60) / 145,
    );
  });

  it('leaves standing still out of a pace', () => {
    const stopped = rows.map((row, i) =>
      i >= 30 && i < 40 ? { ...row, speed: 0, heartrate: 100 } : row,
    );
    const result = rowsDecoupling(stopped, 'speed', [0, 60])!;
    expect(result.durationSec).toBe(50 * 60);
  });
});
