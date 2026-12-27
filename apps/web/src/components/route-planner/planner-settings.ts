import {
  MAX_LOOP_DISTANCE,
  MIN_LOOP_DISTANCE,
  type PlanRouteInput,
  type PreferredSurface,
  type Terrain,
} from '@openathlete/shared';

/** What the form holds besides the points, as typed */
export interface PlannerSettings {
  distance: string;
  trail: boolean;
  green: boolean;
  quiet: boolean;
  surfaces: PreferredSurface[];
  terrain: Terrain | 'custom';
  minAscent: string;
  maxAscent: string;
  maxGrade: string;
}

export const DEFAULT_SETTINGS: PlannerSettings = {
  distance: '10',
  trail: false,
  green: false,
  quiet: false,
  surfaces: [],
  terrain: 'any',
  minAscent: '',
  maxAscent: '',
  maxGrade: '',
};

/** "8,5" included; undefined while empty, NaN when it is no number */
const typedNumber = (typed: string) =>
  typed.trim() ? Number(typed.trim().replace(',', '.')) : undefined;

export const isPicky = ({ surfaces, terrain, maxGrade }: PlannerSettings) =>
  surfaces.length > 0 || terrain !== 'any' || maxGrade.trim() !== '';

const between = (value: number | undefined, min: number, max: number) =>
  value === undefined || (value >= min && value <= max);

export type InvalidField = 'distance' | 'ascent' | 'maxGrade';

/** The settings as the API takes them, or the field that is not right */
export function readSettings(
  settings: PlannerSettings,
  /** Metres in the user's units */
  unit: { distance: number; elevation: number },
  loop: boolean,
): { invalid: InvalidField } | { body: Omit<PlanRouteInput, 'points'> } {
  const { trail, green, quiet, surfaces, terrain } = settings;
  const typed = typedNumber(settings.distance) ?? NaN;
  // "62.14 mi" is a hair over 100 km: rounded, not refused
  const distance = Math.round((typed * unit.distance) / 100) * 100;
  if (loop && !between(distance, MIN_LOOP_DISTANCE, MAX_LOOP_DISTANCE))
    return { invalid: 'distance' };

  const metres = (text: string) => {
    const value = terrain === 'custom' ? typedNumber(text) : undefined;
    return value === undefined ? undefined : value * unit.elevation;
  };
  const minAscent = metres(settings.minAscent);
  const maxAscent = metres(settings.maxAscent);
  if (
    !between(minAscent, 0, 10_000) ||
    !between(maxAscent, minAscent ?? 0, 10_000)
  )
    return { invalid: 'ascent' };
  const maxGrade = typedNumber(settings.maxGrade);
  if (!between(maxGrade, 1, 40)) return { invalid: 'maxGrade' };

  return {
    body: {
      ...(loop && { distance }),
      trail,
      green,
      quiet,
      surfaces,
      terrain: terrain === 'custom' ? 'any' : terrain,
      minAscent,
      maxAscent,
      maxGrade,
    },
  };
}
