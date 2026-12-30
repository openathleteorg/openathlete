export const zwoCyclingSports = new Set([
  'CYCLING',
  'VIRTUAL_RIDE',
  'GRAVEL_RIDE',
  'MOUNTAIN_BIKE_RIDE',
]);

export interface PowerProfile {
  start: number;
  end: number;
}

/** FTP-relative power drawn in the workout profile and written to ZWO. */
export function workoutPowerProfile(
  stepType: string,
  low: number,
  high: number,
  zone: boolean,
): PowerProfile {
  const midpoint = (low + high) / 2;
  if (!zone && low !== high) {
    if (stepType === 'WARMUP') return { start: low, end: high };
    if (stepType === 'COOLDOWN') return { start: high, end: low };
  }
  return { start: midpoint, end: midpoint };
}
