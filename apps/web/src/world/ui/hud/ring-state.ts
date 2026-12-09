import { type PowerZone, zoneColor } from '../../workout/zones';

/** The ring empties to 30 % at most: it still reads as a ring */
const MAX_EMPTY = 0.7;
/** Off target by this share of the target, the ring is as empty as it gets */
const EMPTY_AT = 0.15;

/**
 * How the ring shows the power against the band: full in the zone's colour
 * on target, emptying as the rider drifts off, mango below, sun above.
 * Encourages rather than scolds: never red.
 */
export function ringState(
  powerW: number | null,
  band: [number, number] | null,
  zone: PowerZone | null,
): { empty: number; color: string } {
  const onTarget = zone ? zoneColor(zone) : 'var(--w-sky)';
  if (powerW === null || !band) return { empty: 0, color: onTarget };
  if (powerW >= band[0] && powerW <= band[1])
    return { empty: 0, color: onTarget };
  const target = (band[0] + band[1]) / 2;
  const off = powerW < band[0] ? band[0] - powerW : powerW - band[1];
  return {
    empty: Math.min(MAX_EMPTY, off / (target * EMPTY_AT)),
    color: powerW < band[0] ? 'var(--w-mango)' : 'var(--w-sun)',
  };
}
