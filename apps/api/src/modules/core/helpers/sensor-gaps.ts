/**
 * Longest stretch without a sensor sample that is bridged by default. Watches
 * and apps (Gadgetbridge, smart bands) often write heart rate or altitude in
 * fewer records than the timeline: those short gaps are interpolated so the
 * channel stays aligned with time. A longer one is a real dropout, left open.
 */
const MAX_SENSOR_GAP_SECONDS = 60;

/**
 * Power and cadence change within seconds: a longer gap is left open rather
 * than drawn as an effort nobody measured.
 */
export const MAX_POWER_GAP_SECONDS = 15;

/**
 * Interpolates a short gap, and leaves a longer one as nulls at their own
 * index: the series keeps the length of time, so no later value moves, the
 * chart draws nothing there — as Garmin Connect does while walking — and a
 * metric skips the null.
 */
export function bridgeShortGaps(
  values: (number | null)[],
  time: number[],
  maxGapSeconds = MAX_SENSOR_GAP_SECONDS,
): (number | null)[] | null {
  if (values.length !== time.length) return null;
  if (!values.some((value) => value !== null)) return null;
  const filled = [...values];
  const known = values.flatMap((value, index) =>
    value === null ? [] : [index],
  );
  const first = known[0];
  const last = known[known.length - 1];
  for (let i = 0; i < first; i++) {
    if (time[first] - time[i] <= maxGapSeconds) filled[i] = values[first];
  }
  for (let i = last + 1; i < values.length; i++) {
    if (time[i] - time[last] <= maxGapSeconds) filled[i] = values[last];
  }
  for (let k = 1; k < known.length; k++) {
    const a = known[k - 1];
    const b = known[k];
    if (b - a < 2) continue;
    const span = time[b] - time[a];
    // A walking pause stays a gap, not an invented contact time
    if (span > maxGapSeconds) continue;
    for (let i = a + 1; i < b; i++) {
      const share = span > 0 ? (time[i] - time[a]) / span : 0;
      filled[i] = values[a]! + (values[b]! - values[a]!) * share;
    }
  }
  return filled;
}
