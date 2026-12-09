import { describe, expect, it } from 'vitest';

import { RollingAverage, TargetTally } from './ride-stats';

describe('RollingAverage', () => {
  it('weighs samples by their duration', () => {
    const average = new RollingAverage(3);
    average.push(1, 100);
    average.push(2, 400);
    expect(average.value).toBe(300);
  });

  it('forgets what is older than its window', () => {
    const average = new RollingAverage(3);
    for (let i = 0; i < 60; i++) average.push(0.1, 100);
    for (let i = 0; i < 30; i++) average.push(0.1, 300);
    expect(average.value).toBe(300);
  });

  it('is empty before the first sample', () => {
    expect(new RollingAverage(3).value).toBeNull();
  });
});

describe('TargetTally', () => {
  it('counts the time in the band', () => {
    const tally = new TargetTally();
    tally.add(3, 300, [285, 315]);
    tally.add(1, 250, [285, 315]);
    tally.add(4, 150, null);
    expect(tally.inBandShare).toBe(0.75);
    expect(tally.meanPowerW).toBe(219); // (900 + 250 + 600) / 8
  });

  it('has no share without a target', () => {
    const tally = new TargetTally();
    tally.add(5, 200, null);
    expect(tally.inBandShare).toBeNull();
  });
});
