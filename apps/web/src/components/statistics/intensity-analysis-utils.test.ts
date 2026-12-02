import { describe, expect, it } from 'vitest';

import {
  REFERENCE_DISTRIBUTIONS,
  analyzeIntensity,
  calculatePolarizationIndex,
  classifyByPolarizationIndex,
  classifyDistribution,
  getDistributionDifference,
  isValidDistribution,
} from './intensity-analysis-utils';

describe('isValidDistribution', () => {
  it('accepts a valid distribution', () => {
    expect(isValidDistribution({ z1: 70, z2: 20, z3: 10 })).toBe(true);
  });
  it('rejects negative values', () => {
    expect(isValidDistribution({ z1: -1, z2: 50, z3: 51 })).toBe(false);
  });
  it('rejects a sum far from 100', () => {
    expect(isValidDistribution({ z1: 50, z2: 50, z3: 50 })).toBe(false);
  });
  it('rejects an empty distribution', () => {
    expect(isValidDistribution({ z1: 0, z2: 0, z3: 0 })).toBe(false);
  });
  it('rejects non-finite values', () => {
    expect(isValidDistribution({ z1: NaN, z2: 50, z3: 50 })).toBe(false);
  });
});

describe('calculatePolarizationIndex', () => {
  // Treff et al. (2019), Table 1: [Z1, Z2, Z3, PI]
  const table1: [number, number, number, string][] = [
    [80.0, 0.0, 20.0, '3.18'], // Eq. 2 (Z2 = 0)
    [72.0, 0.0, 28.0, '3.29'], // Eq. 2 (Z2 = 0)
    [68.0, 6.0, 26.0, '2.47'],
    [93.1, 2.3, 4.6, '2.27'],
    [93.0, 1.0, 6.0, '2.75'],
    [57.0, 43.0, 0.0, '0.00'], // Z3 = 0
    [46.0, 54.0, 0.0, '0.00'], // Z3 = 0
    [67.3, 30.2, 2.5, '0.75'], // pyramidal: Z3 < Z2, still computed
    [83.0, 16.0, 1.0, '0.71'],
    [80.4, 17.9, 1.8, '0.91'],
    [77.3, 16.9, 5.8, '1.42'],
    [94.0, 4.0, 2.0, '1.67'],
    [95.0, 3.0, 2.0, '1.80'],
    [74.0, 11.0, 15.0, '2.00'],
  ];

  it.each(table1)('matches Table 1 for %s / %s / %s', (z1, z2, z3, pi) => {
    expect(calculatePolarizationIndex({ z1, z2, z3 })!.toFixed(2)).toBe(pi);
  });

  it('is not valid when Z3 > Z1 (Table 1: 43 / 0 / 57 is n.a.)', () => {
    expect(calculatePolarizationIndex({ z1: 43, z2: 0, z3: 57 })).toBeNull();
    expect(calculatePolarizationIndex({ z1: 10, z2: 20, z3: 70 })).toBeNull();
  });
  it('is computed when Z3 equals Z1', () => {
    expect(
      calculatePolarizationIndex({ z1: 50, z2: 0, z3: 50 }),
    ).not.toBeNull();
  });
  it('is not computed when Eq. 2 is outside its domain', () => {
    expect(calculatePolarizationIndex({ z1: 99, z2: 0, z3: 1 })).toBeNull();
  });
  it('is null for an invalid distribution', () => {
    expect(calculatePolarizationIndex({ z1: 50, z2: 50, z3: 50 })).toBeNull();
    expect(calculatePolarizationIndex({ z1: 0, z2: 0, z3: 0 })).toBeNull();
  });
});

describe('classifyByPolarizationIndex', () => {
  it('classifies PI > 2 as POLARIZED', () => {
    expect(classifyByPolarizationIndex(2.5)).toBe('POLARIZED');
    expect(classifyByPolarizationIndex(2.006)).toBe('POLARIZED');
  });
  it('applies the cut-off to the PI at two decimals', () => {
    expect(classifyByPolarizationIndex(2)).toBe('NON_POLARIZED');
    expect(classifyByPolarizationIndex(2.004)).toBe('NON_POLARIZED');
  });
  it('classifies PI = 0 as NON_POLARIZED', () => {
    expect(classifyByPolarizationIndex(0)).toBe('NON_POLARIZED');
  });
  it('classifies null and non-finite values as UNDEFINED', () => {
    expect(classifyByPolarizationIndex(null)).toBe('UNDEFINED');
    expect(classifyByPolarizationIndex(Infinity)).toBe('UNDEFINED');
  });
});

describe('classifyDistribution', () => {
  it('classifies polarized', () => {
    expect(classifyDistribution({ z1: 80, z2: 5, z3: 15 })).toBe('POLARIZED');
  });
  it('does not call polarized a polarized structure with PI <= 2', () => {
    // 60 / 19 / 21: Z1 > Z3 > Z2 but PI 1.82 (Treff et al., 2019)
    expect(classifyDistribution({ z1: 60, z2: 19, z3: 21 })).toBe('MIXED');
  });
  it('classifies pyramidal', () => {
    expect(classifyDistribution({ z1: 70, z2: 20, z3: 10 })).toBe('PYRAMIDAL');
  });
  it('classifies threshold', () => {
    expect(classifyDistribution({ z1: 30, z2: 50, z3: 20 })).toBe('THRESHOLD');
  });
  it('classifies inverted pyramidal', () => {
    expect(classifyDistribution({ z1: 10, z2: 20, z3: 70 })).toBe(
      'INVERTED_PYRAMIDAL',
    );
  });
  it('classifies ties as mixed', () => {
    expect(classifyDistribution({ z1: 34, z2: 33, z3: 33 })).toBe('MIXED');
  });
  it('classifies an invalid distribution as mixed', () => {
    expect(classifyDistribution({ z1: 0, z2: 0, z3: 0 })).toBe('MIXED');
  });
});

describe('analyzeIntensity', () => {
  it('describes a polarized period', () => {
    const analysis = analyzeIntensity({ low: 80, middle: 5, high: 15 });
    expect(analysis?.distribution).toEqual({ z1: 80, z2: 5, z3: 15 });
    expect(analysis?.model).toBe('POLARIZED');
    expect(analysis?.polarizationClassification).toBe('POLARIZED');
  });
  it('describes a pyramidal period as non-polarized', () => {
    const analysis = analyzeIntensity({ low: 70, middle: 20, high: 10 });
    expect(analysis?.model).toBe('PYRAMIDAL');
    expect(analysis?.polarizationIndex).toBeCloseTo(Math.log10(35), 10);
    expect(analysis?.polarizationClassification).toBe('NON_POLARIZED');
  });
  it('has no PI when Z3 > Z1', () => {
    const analysis = analyzeIntensity({ low: 10, middle: 20, high: 70 });
    expect(analysis?.polarizationIndex).toBeNull();
    expect(analysis?.polarizationClassification).toBe('UNDEFINED');
  });
  it('returns null for a period without intensity time', () => {
    expect(analyzeIntensity({ low: 0, middle: 0, high: 0 })).toBeNull();
  });
});

describe('REFERENCE_DISTRIBUTIONS', () => {
  it('are valid distributions of the shape they illustrate', () => {
    expect(isValidDistribution(REFERENCE_DISTRIBUTIONS.polarized)).toBe(true);
    expect(isValidDistribution(REFERENCE_DISTRIBUTIONS.pyramidal)).toBe(true);
    expect(classifyDistribution(REFERENCE_DISTRIBUTIONS.polarized)).toBe(
      'POLARIZED',
    );
    expect(classifyDistribution(REFERENCE_DISTRIBUTIONS.pyramidal)).toBe(
      'PYRAMIDAL',
    );
  });
});

describe('getDistributionDifference', () => {
  it('is positive for more time than the reference, negative for less', () => {
    expect(
      getDistributionDifference(
        { z1: 60, z2: 15, z3: 25 },
        REFERENCE_DISTRIBUTIONS.pyramidal,
      ),
    ).toEqual({ z1: -10, z2: -5, z3: 15 });
  });
});
