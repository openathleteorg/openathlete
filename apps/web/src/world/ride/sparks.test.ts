import { describe, expect, it } from 'vitest';

import { SparksMeter } from './sparks';

describe('Sparks earned riding', () => {
  it('pay 10 a minute at FTP, in proportion, held to 150 %', () => {
    const at = (power: number) => {
      const meter = new SparksMeter();
      for (let s = 0; s < 600; s += 1) meter.add(1, power, 250);
      return meter.total;
    };
    expect(at(250)).toBe(100);
    expect(at(125)).toBe(50);
    expect(at(1000)).toBe(150);
    expect(at(0)).toBe(0);
  });

  it('hands out whole Sparks once, and takes back a failed send', () => {
    const meter = new SparksMeter();
    for (let s = 0; s < 90; s += 1) meter.add(1, 200, 200);
    expect(meter.take()).toBe(15);
    expect(meter.take()).toBe(0);
    meter.giveBack(15);
    for (let s = 0; s < 30; s += 1) meter.add(1, 200, 200);
    expect(meter.take()).toBe(20);
    expect(meter.total).toBe(20);
  });
});
