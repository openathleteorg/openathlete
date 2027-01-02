import { describe, expect, it } from 'vitest';

import { torqueStream } from './torque';

describe('torqueStream', () => {
  it('divides power by angular velocity', () => {
    const [seated, grinding] = torqueStream([300, 300], [90, 60]);
    expect(seated).toBeCloseTo(31.83, 2);
    expect(grinding).toBeCloseTo(47.75, 2);
  });

  it('is missing where the cadence is 0 or missing, or the power is', () => {
    expect(torqueStream([200, 200, null, NaN], [0, null, 90, 90])).toEqual([
      null,
      null,
      null,
      null,
    ]);
    // A cadence channel shorter than the power one
    expect(torqueStream([200, 200], [90])[1]).toBeNull();
  });

  it('ignores a crank barely turning, which would read as hundreds of Nm', () => {
    expect(torqueStream([300, 300], [5, 19])).toEqual([null, null]);
    expect(torqueStream([300], [20])[0]).toBeCloseTo(143.24, 2);
  });

  it('keeps 0 W while pedalling', () => {
    expect(torqueStream([0], [90])).toEqual([0]);
  });
});
