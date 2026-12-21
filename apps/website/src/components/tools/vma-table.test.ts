import { describe, expect, it } from 'vitest';

import { parseVmas, repMeters, repSeconds } from './vma-table';

describe('VMA pace table', () => {
  it('times a rep at a share of VMA', () => {
    // 18 km/h is 5 m/s: 400 m in 80 s, and in 72.7 s at 110 %
    expect(repSeconds(18, 100, 400)).toBeCloseTo(80);
    expect(repSeconds(18, 110, 400)).toBeCloseTo(72.73, 2);
    expect(repMeters(18, 100, 30)).toBeCloseTo(150);
  });

  it('reads a group typed with dots, decimal commas and spaces', () => {
    expect(parseVmas('17,5 14, 15.5; 14')).toEqual([14, 15.5, 17.5]);
    expect(parseVmas('14,16')).toEqual([14.16]);
    expect(parseVmas('14, 16')).toEqual([14, 16]);
  });

  it('falls back to 10 to 22 km/h', () => {
    expect(parseVmas('')).toHaveLength(13);
    expect(parseVmas('abc 99')[0]).toBe(10);
  });
});
