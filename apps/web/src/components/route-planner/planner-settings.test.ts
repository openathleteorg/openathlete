import { describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS, readSettings } from './planner-settings';

const METRIC = { distance: 1000, elevation: 1 };
const IMPERIAL = { distance: 1609.344, elevation: 0.3048 };

describe('readSettings', () => {
  it('reads a decimal comma and the units of the user', () => {
    expect(
      readSettings({ ...DEFAULT_SETTINGS, distance: '8,5' }, METRIC, true),
    ).toMatchObject({ body: { distance: 8500 } });
    expect(
      readSettings(
        { ...DEFAULT_SETTINGS, terrain: 'custom', minAscent: '100' },
        IMPERIAL,
        true,
      ),
    ).toMatchObject({
      body: { distance: 16100, minAscent: 30.48, terrain: 'any' },
    });
  });

  it('asks for a distance only when loops are suggested', () => {
    const settings = { ...DEFAULT_SETTINGS, distance: '' };
    expect(readSettings(settings, METRIC, true)).toEqual({
      invalid: 'distance',
    });
    expect(readSettings(settings, METRIC, false)).not.toHaveProperty(
      'body.distance',
    );
  });

  it('names the field that is not right', () => {
    const custom = { ...DEFAULT_SETTINGS, terrain: 'custom' as const };
    expect(
      readSettings(
        { ...custom, minAscent: '300', maxAscent: '200' },
        METRIC,
        true,
      ),
    ).toEqual({ invalid: 'ascent' });
    expect(
      readSettings({ ...DEFAULT_SETTINGS, maxGrade: 'steep' }, METRIC, true),
    ).toEqual({ invalid: 'maxGrade' });
  });
});
