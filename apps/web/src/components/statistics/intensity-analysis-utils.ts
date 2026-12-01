import type { IntensityRow } from './intensity-data';
import type {
  IntensityAnalysis,
  IntensityModel,
  PolarizationClassification,
  ZoneDistribution,
} from './intensity-analysis.types';

/**
 * A distribution is valid when its three shares are finite, within 0-100
 * and add up to about 100%. An empty period (0 / 0 / 0) is not valid.
 */
export function isValidDistribution({ z1, z2, z3 }: ZoneDistribution): boolean {
  const values = [z1, z2, z3];

  return (
    values.every(Number.isFinite) &&
    values.every((value) => value >= 0 && value <= 100) &&
    Math.abs(z1 + z2 + z3 - 100) <= 0.5
  );
}

/** Z2 = 0 would divide by zero: Treff et al. (2019), Eq. 2, uses 0.01 */
const EMPTY_ZONE_2 = 0.01;

/**
 * Polarization Index, Treff et al. (2019), doi:10.3389/fphys.2019.00707.
 * Zones are proportions (percent / 100).
 *
 * - Eq. 1: PI = log10(Z1 / Z2 * Z3 * 100)
 * - Eq. 2, when Z2 = 0: PI = log10(Z1 / 0.01 * (Z3 - 0.01) * 100)
 * - Z3 = 0: PI is 0 by definition.
 * - Z3 > Z1: PI is not valid and must not be calculated (null).
 *
 * Also null for an invalid distribution, and when Eq. 2 is outside its
 * domain (Z2 = 0 and Z3 <= 1%), which the paper does not define.
 */
export function calculatePolarizationIndex({
  z1,
  z2,
  z3,
}: ZoneDistribution): number | null {
  if (!isValidDistribution({ z1, z2, z3 })) {
    return null;
  }

  if (z3 === 0) {
    return 0;
  }

  if (z3 > z1) {
    return null;
  }

  const [zone1, zone2, zone3] = [z1 / 100, z2 / 100, z3 / 100];

  const raw =
    zone2 === 0
      ? (zone1 / EMPTY_ZONE_2) * (zone3 - EMPTY_ZONE_2) * 100
      : (zone1 / zone2) * zone3 * 100;

  if (!Number.isFinite(raw) || raw <= 0) {
    return null;
  }

  return Math.log10(raw);
}

/**
 * PI > 2.00: polarized. PI <= 2.00: non-polarized. null: not available.
 *
 * The paper states the PI to two decimals, so the cut-off is applied to the
 * rounded value, the one that is displayed (74 / 11 / 15 gives 2.004 and is
 * 2.00 in the paper's Table 1: non-polarized).
 */
export function classifyByPolarizationIndex(
  pi: number | null,
): PolarizationClassification {
  if (pi === null || !Number.isFinite(pi)) {
    return 'UNDEFINED';
  }

  return Math.round(pi * 100) / 100 > 2 ? 'POLARIZED' : 'NON_POLARIZED';
}

/**
 * Shape of a three-zone distribution, from the order of its shares.
 *
 * POLARIZED: Z1 > Z3 > Z2 and PI > 2 (Treff et al., 2019: both conditions)
 * PYRAMIDAL: Z1 > Z2 > Z3
 * THRESHOLD: Z2 is the largest
 * INVERTED_PYRAMIDAL: Z3 > Z2 > Z1
 * MIXED: anything else (ties, invalid distribution)
 */
export function classifyDistribution({
  z1,
  z2,
  z3,
}: ZoneDistribution): IntensityModel {
  if (!isValidDistribution({ z1, z2, z3 })) {
    return 'MIXED';
  }

  if (
    z1 > z3 &&
    z3 > z2 &&
    classifyByPolarizationIndex(
      calculatePolarizationIndex({ z1, z2, z3 }),
    ) === 'POLARIZED'
  ) {
    return 'POLARIZED';
  }
  if (z1 > z2 && z2 > z3) return 'PYRAMIDAL';
  if (z2 > z1 && z2 > z3) return 'THRESHOLD';
  if (z3 > z2 && z2 > z1) return 'INVERTED_PYRAMIDAL';

  return 'MIXED';
}

/**
 * Describes the intensity distribution of a period. Returns null when the
 * period holds no intensity time. It describes, it never prescribes.
 */
export function analyzeIntensity({
  low,
  middle,
  high,
}: Pick<IntensityRow, 'low' | 'middle' | 'high'>): IntensityAnalysis | null {
  const distribution = { z1: low, z2: middle, z3: high };

  if (!isValidDistribution(distribution)) {
    return null;
  }

  const polarizationIndex = calculatePolarizationIndex(distribution);

  return {
    distribution,
    model: classifyDistribution(distribution),
    polarizationIndex,
    polarizationClassification: classifyByPolarizationIndex(polarizationIndex),
  };
}

/**
 * Example distributions that Treff et al. (2019, doi:10.3389/fphys.2019.00707)
 * give for each shape: polarized (80-5-15 or 75-5-20) and pyramidal
 * (70-20-10). They illustrate a shape; they are not targets.
 */
export const REFERENCE_DISTRIBUTIONS = {
  polarized: { z1: 75, z2: 5, z3: 20 },
  pyramidal: { z1: 70, z2: 20, z3: 10 },
} as const satisfies Record<string, ZoneDistribution>;

/**
 * Gap between a distribution and a reference, in percentage points.
 * Positive: more time than the reference. Negative: less.
 */
export function getDistributionDifference(
  actual: ZoneDistribution,
  reference: ZoneDistribution,
): ZoneDistribution {
  return {
    z1: actual.z1 - reference.z1,
    z2: actual.z2 - reference.z2,
    z3: actual.z3 - reference.z3,
  };
}
