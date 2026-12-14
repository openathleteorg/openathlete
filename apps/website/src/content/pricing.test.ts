import { describe, expect, it } from 'vitest';

import {
  type OrganisationTier,
  organisationCosts,
  organisationTierFor,
} from '@openathlete/shared';

import {
  trainingPeaksBasicYearly,
  trainingPeaksPremiumYearly,
} from './pricing';

/** The three structures the Organisations page is read with */
const CASES = [
  { athletes: 120, coaches: 5 },
  { athletes: 300, coaches: 8 },
  { athletes: 600, coaches: 20 },
] as const;

const tierOf = (athletes: number) =>
  organisationTierFor(athletes) as OrganisationTier;

describe('TrainingPeaks, athletes on Basic', () => {
  it.each([
    [CASES[0], 3299.4],
    [CASES[1], 5279.04],
    [CASES[2], 13197.6],
  ])('%o costs one unlimited Coach Edition per coach', (structure, yearly) => {
    expect(
      trainingPeaksBasicYearly(structure.athletes, structure.coaches),
    ).toBe(yearly);
  });

  it('keeps the first price while every coach has at most 4 athletes', () => {
    expect(trainingPeaksBasicYearly(8, 2)).toBe(527.76);
    expect(trainingPeaksBasicYearly(9, 2)).toBe(1319.76);
  });
});

describe('TrainingPeaks, athletes on Premium paid by the coaches', () => {
  it.each([
    // (5 × 21.99 + 115 × 7.20) × 12
    [CASES[0], 11255.4],
    // (8 × 21.99 + 292 × 6.30) × 12
    [CASES[1], 24186.24],
    // (20 × 21.99 + 580 × 5.40) × 12
    [CASES[2], 42861.6],
  ])('%o follows the bracket of its athlete count', (structure, yearly) => {
    expect(
      trainingPeaksPremiumYearly(structure.athletes, structure.coaches),
    ).toBe(yearly);
  });

  it('is unchanged for a single coach below 50 athletes', () => {
    expect(trainingPeaksPremiumYearly(15)).toBe(1700.28);
  });
});

describe('Organisation, with its own brand', () => {
  it.each([
    // 150 + 90 a month, 490 once
    [CASES[0].athletes, 'eur', 15000, 9000, 49000],
    [CASES[1].athletes, 'eur', 29000, 9000, 49000],
    // From the 600 tier the brand is included
    [CASES[2].athletes, 'eur', 52500, 0, 0],
    [CASES[0].athletes, 'usd', 17500, 10500, 56500],
    [CASES[2].athletes, 'usd', 60500, 0, 0],
  ] as const)(
    '%i athletes in %s',
    (athletes, currency, tierMonthly, brandMonthly, brandSetup) => {
      const costs = organisationCosts(tierOf(athletes), {
        billing: 'monthly',
        currency,
        brand: true,
      });
      expect(costs).toMatchObject({ tierMonthly, brandMonthly, brandSetup });
    },
  );

  it('adds nothing without the brand', () => {
    expect(
      organisationCosts(tierOf(300), {
        billing: 'yearly',
        currency: 'eur',
        brand: false,
      }),
    ).toEqual({
      tierMonthly: 29000,
      brandMonthly: 0,
      brandSetup: 0,
      firstYear: 348000,
      nextYears: 348000,
    });
  });
});

describe('Organisation, first year and the years after', () => {
  it.each([
    // (150 + 90) × 12 + 490, then without the setup
    [CASES[0].athletes, 337000, 288000],
    [CASES[1].athletes, 505000, 456000],
    [CASES[2].athletes, 630000, 630000],
  ])('%i athletes with the brand', (athletes, firstYear, nextYears) => {
    expect(
      organisationCosts(tierOf(athletes), {
        billing: 'monthly',
        currency: 'eur',
        brand: true,
      }),
    ).toMatchObject({ firstYear, nextYears });
  });

  it('charges 20 % more on the tier alone without commitment', () => {
    expect(
      organisationCosts(tierOf(120), {
        billing: 'flexible',
        currency: 'eur',
        brand: true,
      }),
    ).toMatchObject({ tierMonthly: 18000, brandMonthly: 9000 });
  });
});
