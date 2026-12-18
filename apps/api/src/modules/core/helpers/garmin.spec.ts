import { extractGarminFitNutrition } from './garmin';

describe('extractGarminFitNutrition', () => {
  const sessions = (obj: Record<string, unknown>) =>
    [obj] as Array<Record<string, unknown>>;

  it('returns undefined for empty or missing input', () => {
    expect(extractGarminFitNutrition(undefined)).toBeUndefined();
    expect(extractGarminFitNutrition([])).toBeUndefined();
  });

  it('extracts the four validated fields (177/178/179/196)', () => {
    expect(
      extractGarminFitNutrition(
        sessions({ '177': 300, '178': 865, '179': 650, '196': 128 }),
      ),
    ).toEqual({
      caloriesConsumed: 300,
      sweatLostMl: 865,
      fluidsIngestedMl: 650,
      restingCalories: 128,
    });
  });

  it('accepts unknown_-prefixed aliases', () => {
    expect(
      extractGarminFitNutrition(
        sessions({ unknown_177: 300, unknown_179: 650 }),
      ),
    ).toEqual({ caloriesConsumed: 300, fluidsIngestedMl: 650 });
  });

  it('ignores non-finite / non-numeric values', () => {
    expect(
      extractGarminFitNutrition(
        sessions({ '177': 'abc', '178': NaN, '179': 650 }),
      ),
    ).toEqual({ fluidsIngestedMl: 650 });
  });

  it('treats 0 as a valid value (not "missing")', () => {
    expect(
      extractGarminFitNutrition(sessions({ '177': 0, '178': 90, '179': 162 })),
    ).toEqual({ caloriesConsumed: 0, sweatLostMl: 90, fluidsIngestedMl: 162 });
  });

  it('returns undefined when no nutrition field is present', () => {
    expect(
      extractGarminFitNutrition(sessions({ workoutRpe: 5, heartRate: 120 })),
    ).toBeUndefined();
  });

  it('returns the first session carrying nutrition data', () => {
    expect(
      extractGarminFitNutrition([
        { heartRate: 100 } as Record<string, unknown>,
        { '178': 500 } as Record<string, unknown>,
      ]),
    ).toEqual({ sweatLostMl: 500 });
  });
});
