/** Time shares, in percent, of the three-zone model: Z1 < LT1 < Z2 < LT2 < Z3 */
export interface ZoneDistribution {
  z1: number;
  z2: number;
  z3: number;
}

export type IntensityModel =
  | 'POLARIZED'
  | 'PYRAMIDAL'
  | 'THRESHOLD'
  | 'INVERTED_PYRAMIDAL'
  | 'MIXED';

/** Analysis windows offered to the athlete, in weeks */
export type IntensityPeriod = 4 | 8 | 12;

export type PolarizationClassification =
  | 'POLARIZED'
  | 'NON_POLARIZED'
  | 'UNDEFINED';

export interface IntensityAnalysis {
  distribution: ZoneDistribution;
  model: IntensityModel;
  polarizationIndex: number | null;
  polarizationClassification: PolarizationClassification;
}
