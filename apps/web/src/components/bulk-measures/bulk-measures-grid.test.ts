import { describe, expect, it } from 'vitest';

import { checkCell, parseDecimal, parsePaste } from './bulk-measures-grid';

describe('bulk entry grid', () => {
  it('reads both decimal separators, and nothing else', () => {
    expect(parseDecimal('57,5')).toBe(57.5);
    expect(parseDecimal(' 57.5 ')).toBe(57.5);
    expect(parseDecimal('57,5,1')).toBeNull();
    expect(parseDecimal('abc')).toBeNull();
  });

  it('stores values in metric units, and flags slips', () => {
    // 150 lb typed by a coach in imperial units
    const pounds = checkCell('WEIGHT', '150', 'IMPERIAL');
    expect(pounds).toMatchObject({ kind: 'value', unusual: false });
    expect(pounds.kind === 'value' && Math.round(pounds.value * 10) / 10).toBe(
      68,
    );
    expect(checkCell('HR_REST', '12', 'METRIC')).toMatchObject({
      kind: 'value',
      unusual: true,
    });
    expect(checkCell('HR_REST', '', 'METRIC')).toEqual({ kind: 'empty' });
    expect(checkCell('WEIGHT', '5000', 'METRIC')).toEqual({ kind: 'invalid' });
  });

  it("bounds a coach's measure by its template only", () => {
    expect(checkCell('custom:3', '9', 'METRIC', 'urine_color')).toMatchObject({
      unusual: true,
    });
    expect(checkCell('custom:3', '9', 'METRIC', null)).toMatchObject({
      unusual: false,
    });
  });

  it('splits a spreadsheet copy into rows and cells', () => {
    expect(parsePaste('57,5\t48\r\n61\t52\n')).toEqual([
      ['57,5', '48'],
      ['61', '52'],
    ]);
  });
});
