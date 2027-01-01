import { extractGarminFitNutrition } from './garmin';

describe('extractGarminFitNutrition', () => {
  // FIT file_id manufacturer enum value for Garmin (see activity-fit.ts).
  const GARMIN = 1;
  const sessions = (obj: Record<string, unknown>) =>
    [obj] as Array<Record<string, unknown>>;

  it('returns undefined for empty or missing input', () => {
    expect(extractGarminFitNutrition(undefined, GARMIN)).toBeUndefined();
    expect(extractGarminFitNutrition([], GARMIN)).toBeUndefined();
  });

  it('extracts the three validated fields (177/178/179)', () => {
    expect(
      extractGarminFitNutrition(
        sessions({ '177': 300, '178': 865, '179': 650 }),
        GARMIN,
      ),
    ).toEqual({
      caloriesConsumed: 300,
      sweatLostMl: 865,
      fluidsIngestedMl: 650,
    });
  });

  it('accepts unknown_-prefixed aliases', () => {
    expect(
      extractGarminFitNutrition(
        sessions({ unknown_177: 300, unknown_179: 650 }),
        GARMIN,
      ),
    ).toEqual({ caloriesConsumed: 300, fluidsIngestedMl: 650 });
  });

  it('ignores non-finite / non-numeric values', () => {
    expect(
      extractGarminFitNutrition(
        sessions({ '177': 'abc', '178': NaN, '179': 650 }),
        GARMIN,
      ),
    ).toEqual({ fluidsIngestedMl: 650 });
  });

  it('treats 0 as a valid value (not "missing")', () => {
    expect(
      extractGarminFitNutrition(
        sessions({ '177': 0, '178': 90, '179': 162 }),
        GARMIN,
      ),
    ).toEqual({ caloriesConsumed: 0, sweatLostMl: 90, fluidsIngestedMl: 162 });
  });

  it('returns undefined when no nutrition field is present', () => {
    expect(
      extractGarminFitNutrition(
        sessions({ workoutRpe: 5, heartRate: 120 }),
        GARMIN,
      ),
    ).toBeUndefined();
  });

  it('returns the first session carrying nutrition data', () => {
    expect(
      extractGarminFitNutrition(
        [
          { heartRate: 100 } as Record<string, unknown>,
          { '178': 500 } as Record<string, unknown>,
        ],
        GARMIN,
      ),
    ).toEqual({ sweatLostMl: 500 });
  });

  it('gates on the file manufacturer: non-Garmin files are not extracted', () => {
    // Fields 177-179 are Garmin-proprietary; another brand reusing those
    // field numbers must not be read as nutrition. A missing manufacturer
    // (cannot confirm Garmin) is also rejected.
    expect(
      extractGarminFitNutrition(sessions({ '177': 300, '178': 865 }), 2),
    ).toBeUndefined();
    expect(
      extractGarminFitNutrition(sessions({ '177': 300 }), undefined),
    ).toBeUndefined();
  });
});
