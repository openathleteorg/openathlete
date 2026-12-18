import { describe, expect, it } from 'vitest';

import {
  MAX_BULK_ATHLETES,
  saveBulkMeasuresDtoSchema,
} from './bulk-measures.dto';

const valid = (cells: { athleteId: number; key: string; value: number }[]) =>
  saveBulkMeasuresDtoSchema.safeParse({ date: '2026-12-07', cells }).success;

describe('bulk entry', () => {
  it("takes metric types and the coach's measures, within their limits", () => {
    expect(
      valid([
        { athleteId: 1, key: 'WEIGHT', value: 58.5 },
        { athleteId: 1, key: 'custom:4', value: -3 },
      ]),
    ).toBe(true);
    expect(valid([{ athleteId: 1, key: 'WEIGHT', value: 5000 }])).toBe(false);
    expect(valid([{ athleteId: 1, key: 'custom:x', value: 1 }])).toBe(false);
  });

  it('refuses more athletes than a squad', () => {
    const cells = Array.from({ length: MAX_BULK_ATHLETES + 1 }, (_, index) => ({
      athleteId: index + 1,
      key: 'HR_REST',
      value: 50,
    }));
    expect(valid(cells)).toBe(false);
    expect(valid(cells.slice(1))).toBe(true);
  });
});
