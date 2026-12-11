import { TRAINING_ZONE_TYPE } from '../types/misc/core/training-zone-type.enum';
import { zonePaletteColor } from './zone-colors';
import type { ZoneModelTable } from './zone-models';

/** Where the top zone stops: no ceiling for heart rate, sprints for power */
const HEART_RATE_CEILING = 250;
const POWER_CEILING_SHARE = 1.5;
/** Pace zones are bounded on the slow and fast side alike */
const SLOWEST_PACE_FACTOR = 2;
const FASTEST_PACE_FACTOR = 0.75;

const toSecond = (minutes: number) =>
  Math.round((Math.round(minutes * 60) / 60) * 10000) / 10000;
const SECOND = 1 / 60;

/**
 * The zones of a model from a threshold: bpm or watts, or a pace in minutes
 * per km. Limits do not overlap: a zone ends a beat, a watt or a second
 * before the next one starts. Null for a threshold that is not a number
 * above zero, or a table of another zone type.
 */
export function thresholdZones(
  type: TRAINING_ZONE_TYPE,
  threshold: number,
  table: ZoneModelTable,
  label: (zone: ZoneModelTable['zones'][number]) => {
    name: string;
    description: string;
  },
) {
  if (!(threshold > 0) || !Number.isFinite(threshold)) return null;
  if (table.type !== type) return null;
  const count = table.zones.length;
  const zone = (index: number, min: number, max: number) => ({
    ...label(table.zones[index]),
    color: zonePaletteColor(index, count),
    min,
    max,
  });

  if (type === TRAINING_ZONE_TYPE.PACE) {
    if (!table.paceLimits || table.paceLimits.length !== count - 1) return null;
    // Slowest first, as the editor lists pace zones
    const limits = table.paceLimits.map((factor) =>
      toSecond(threshold * factor),
    );
    const slowest = toSecond(threshold * SLOWEST_PACE_FACTOR);
    const fastest = toSecond(threshold * FASTEST_PACE_FACTOR);
    return table.zones.map((_, index) =>
      zone(
        index,
        index < count - 1 ? limits[index] : fastest,
        index === 0 ? slowest : toSecond(limits[index - 1] - SECOND),
      ),
    );
  }

  if (!table.starts || table.starts.length !== count) return null;
  const starts = table.starts.map((share) => Math.round(share * threshold));
  // Above the last limit, room for sprints
  const ceiling =
    type === TRAINING_ZONE_TYPE.HEARTRATE
      ? HEART_RATE_CEILING
      : Math.round(
          threshold *
            (table.starts[count - 1] < POWER_CEILING_SHARE
              ? POWER_CEILING_SHARE
              : table.starts[count - 1] + 0.5),
        );
  return starts.map((start, index) =>
    zone(
      index,
      start,
      index + 1 < starts.length ? starts[index + 1] - 1 : ceiling,
    ),
  );
}

/** Speed boundaries used by the workout profile when no pace zones are set. */
export const VMA_PERCENTAGES = [70, 80, 90, 100] as const;

export function vmaZones(kmh: number) {
  // At the boundary the faster zone includes the exact speed.
  const limits = VMA_PERCENTAGES.map((percent) =>
    Math.floor(360000 / (kmh * percent)),
  );
  return [Math.round(7200 / kmh), ...limits].map((seconds, index) => ({
    min:
      (limits[index] === undefined
        ? Math.round(2700 / kmh)
        : limits[index] + 1) / 60,
    max: seconds / 60,
  }));
}
