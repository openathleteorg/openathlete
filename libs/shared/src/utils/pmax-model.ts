import type { BestRecordDto } from '../types/dtos/core/records.dto';
import { RECORD_TYPE } from '../types/misc/core/record-type.enum';

/**
 * Upper bound (seconds) for the "short" durations used to estimate Pmax.
 *
 * Pmax (maximal neuromuscular power) ≈ best average power over a very short
 * duration. 60 s is a robust bound: the best 5 s effort is almost always the
 * peak, and including 15/30/60 s avoids fragility when the 5 s record is
 * missing.
 */
const PMAX_MAX_DURATION_SECONDS = 60;

export { PMAX_MAX_DURATION_SECONDS };

/**
 * Estimate Pmax (maximal power, in watts) from short-duration power bests.
 *
 * Pmax = best short-duration power (≤ 60 s), NOT a joint Monod–Scherrer 3P
 * fit — this keeps CP/W' stable (the 2P fit lives in `power-estimation`).
 *
 * The caller MUST pass records **combined** outdoor + indoor/virtual
 * (CYCLING + VIRTUAL_RIDE), best per duration.
 *
 * @returns Estimated Pmax (watts), or `null` when no POWER record ≤ 60 s
 *          exists (the caller then exposes `pmax: null`).
 */
export function estimatePmax(records: BestRecordDto[]): number | null {
  let pmax: number | null = null;
  for (const r of records) {
    if (r.type !== RECORD_TYPE.POWER) continue;
    if (r.duration == null) continue;
    if (r.duration > PMAX_MAX_DURATION_SECONDS) continue;
    if (!(r.value > 0)) continue;
    if (pmax === null || r.value > pmax) pmax = r.value;
  }
  return pmax;
}
