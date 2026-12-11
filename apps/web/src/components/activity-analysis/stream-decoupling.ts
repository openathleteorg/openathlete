import { Decoupling, aerobicDecoupling } from '@openathlete/shared';

import { ChartRow, TrackKey } from './tracks';

/** What the heart rate is read against: power, or pace on foot or by boat */
export type DecouplingOutput = 'power' | 'gap' | 'speed';

// Power when there is some, else pace, grade adjusted on foot
const OUTPUT_PREFERENCE: DecouplingOutput[] = ['power', 'gap', 'speed'];

// Slower than a slow walk is standing still, which says nothing of the drift
const MOVING_SPEED = 0.5;

/**
 * The output to read heart rate against, among the tracks of every activity
 * given: two activities compare only on the same output. Undefined without
 * heart rate or without a common output.
 */
export function decouplingOutput(
  ...trackLists: TrackKey[][]
): DecouplingOutput | undefined {
  if (!trackLists.every((tracks) => tracks.includes('heartrate')))
    return undefined;
  return OUTPUT_PREFERENCE.find((output) =>
    trackLists.every((tracks) => tracks.includes(output)),
  );
}

/**
 * Decoupling of the rows [start, end] (unsmoothed, on time), standing still
 * left out unless the output is power.
 */
export function rowsDecoupling(
  rows: ChartRow[],
  output: DecouplingOutput,
  range: [number, number],
): Decoupling | null {
  return aerobicDecoupling(
    rows.map((row) => row[output]),
    rows.map((row) => row.heartrate),
    rows.map((row) => row.time),
    range,
    (value) => output !== 'power' && value < MOVING_SPEED,
  );
}

/**
 * The efficiency factor as the app writes it: watts per beat, or metres per
 * minute per beat for a pace.
 */
export function displayedEfficiencyFactor(
  decoupling: Decoupling,
  output: DecouplingOutput,
): number {
  return output === 'power'
    ? decoupling.efficiencyFactor
    : decoupling.efficiencyFactor * 60;
}
