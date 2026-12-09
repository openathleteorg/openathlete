import { m } from '@/paraglide/messages';

import type { ErgInterval } from '../../workout/erg-plan';

/** "FC 125–140 bpm": what a step without power asks for, as written */
export function goalLabel(interval: ErgInterval): string | null {
  if (interval.heartRateBpm)
    return `${m.world_hud_heart_rate()} ${range(interval.heartRateBpm)} bpm`;
  if (interval.cadenceRpm)
    return `${m.world_hud_cadence()} ${range(interval.cadenceRpm)} rpm`;
  return null;
}

const range = ([low, high]: [number, number]) =>
  low === high ? `${low}` : `${low}–${high}`;
