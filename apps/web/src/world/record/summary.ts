import type { RideRecord, RideSample } from './recorder';

/**
 * Normalized power (Coggan): the fourth root of the mean of the fourth
 * powers of the 30 s rolling average power. Allen & Coggan, "Training and
 * Racing with a Power Meter", 2nd ed. (VeloPress, 2010), ch. 7. Null below
 * 30 s, where the rolling average is not defined.
 */
export function normalizedPower(powers: number[]): number | null {
  const window = 30;
  if (powers.length < window) return null;
  let sum = 0;
  let total = 0;
  for (let i = 0; i < powers.length; i += 1) {
    sum += powers[i];
    if (i >= window) sum -= powers[i - window];
    if (i >= window - 1) total += (sum / window) ** 4;
  }
  return Math.round((total / (powers.length - window + 1)) ** 0.25);
}

export interface RideSummary {
  /** s of riding (timer time) and from start to end (elapsed) */
  timerS: number;
  elapsedS: number;
  distanceM: number;
  ascentM: number;
  avgPowerW: number | null;
  maxPowerW: number | null;
  normalizedPowerW: number | null;
  /** J at the cranks: the sum of the 1 s powers */
  workJ: number;
  avgHeartRateBpm: number | null;
  maxHeartRateBpm: number | null;
  /** Over the seconds the legs turned, as head units average it */
  avgCadenceRpm: number | null;
  avgSpeedMs: number;
  maxSpeedMs: number;
}

const mean = (values: number[]) =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;

export function summarize(record: RideRecord, from = 0, to?: number) {
  return summarizeSamples(record.samples.slice(from, to), record);
}

function summarizeSamples(
  samples: RideSample[],
  record: RideRecord,
): RideSummary {
  const powers = samples.map((s) => s.powerW);
  const hr = samples.flatMap((s) => (s.heartRateBpm ? [s.heartRateBpm] : []));
  const cadence = samples.flatMap((s) => (s.cadenceRpm ? [s.cadenceRpm] : []));
  let ascent = 0;
  for (let i = 1; i < samples.length; i += 1)
    ascent += Math.max(0, samples[i].altitudeM - samples[i - 1].altitudeM);
  const first = samples[0];
  const last = samples[samples.length - 1];
  // The distance of the first second counts: it starts from where the
  // previous lap ended, or from 0
  const startDistance = first ? first.distanceM - first.speedMs : 0;
  const distance = last ? last.distanceM - Math.max(0, startDistance) : 0;
  const timerS = samples.length;
  const avgPower = mean(powers);
  return {
    timerS,
    elapsedS:
      last && first ? Math.round((last.at - record.startedAt) / 1000) : 0,
    distanceM: distance,
    ascentM: Math.round(ascent),
    avgPowerW: avgPower === null ? null : Math.round(avgPower),
    maxPowerW: powers.length ? Math.max(...powers) : null,
    normalizedPowerW: normalizedPower(powers),
    workJ: powers.reduce((a, b) => a + b, 0),
    avgHeartRateBpm: hr.length ? Math.round(mean(hr)!) : null,
    maxHeartRateBpm: hr.length ? Math.max(...hr) : null,
    avgCadenceRpm: cadence.length ? Math.round(mean(cadence)!) : null,
    avgSpeedMs: timerS ? distance / timerS : 0,
    maxSpeedMs: samples.length ? Math.max(...samples.map((s) => s.speedMs)) : 0,
  };
}

/**
 * A channel the file can carry, or null: the API leaves out a channel that
 * misses on some records, so a strap that drops a few beats is filled from
 * the nearest value rather than losing heart rate for the whole ride.
 */
export function filledChannel(values: (number | null)[]): number[] | null {
  const firstKnown = values.findIndex((v) => v !== null);
  if (firstKnown < 0) return null;
  let last = values[firstKnown] as number;
  return values.map((v) => {
    if (v !== null) last = v;
    return last;
  });
}
