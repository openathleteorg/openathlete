import { formatTick } from '@/utils/number-format';

import type { CreateWorkoutStepDto, UnitSystem } from '@openathlete/shared';
import {
  METERS_PER_MILE,
  WORKOUT_DURATION_TYPE,
  WORKOUT_STEP_TYPE,
  roundImperialDistance,
} from '@openathlete/shared';

/** 0:45, 12:30, 1:05:00 — a running clock */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const min = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return h > 0 ? `${h}:${pad(min)}:${pad(s)}` : `${min}:${pad(s)}`;
}

/** A total as people say it: 45 min, 1 h 20, 1 h */
export function formatTotal(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${h} h ${String(rest).padStart(2, '0')}` : `${h} h`;
}

/** A total distance: 850 m, 12.4 km, or 0.53 mi, 7.7 mi */
export function formatKm(
  meters: number,
  unitSystem: UnitSystem = 'METRIC',
): string {
  if (unitSystem === 'IMPERIAL') {
    const mi = meters / METERS_PER_MILE;
    return `${formatTick(mi, mi >= 10 ? 1 : 2)} mi`;
  }
  if (meters < 1000) return `${Math.round(meters)} m`;
  const km = meters / 1000;
  return `${formatTick(km, km >= 10 ? 1 : 2)} km`;
}

/** The step length as written on its row: 10', 1'30, 400 m, 12 reps */
export function formatStepLength(
  step: Pick<CreateWorkoutStepDto, 'durationType' | 'durationValue'>,
  unitSystem: UnitSystem = 'METRIC',
): string | null {
  const value = step.durationValue ?? 0;
  switch (step.durationType) {
    case WORKOUT_DURATION_TYPE.TIME: {
      const total = Math.round(value);
      const h = Math.floor(total / 3600);
      const min = Math.floor((total % 3600) / 60);
      const s = total % 60;
      if (h > 0) return min ? `${h}h${String(min).padStart(2, '0')}` : `${h}h`;
      if (min === 0) return `${s}"`;
      return s ? `${min}'${String(s).padStart(2, '0')}` : `${min}'`;
    }
    case WORKOUT_DURATION_TYPE.DISTANCE: {
      // In the unit it was planned in, as the text writes it: 400 m, 1 mi
      const imperial =
        unitSystem === 'IMPERIAL' ? roundImperialDistance(value) : null;
      if (imperial) return `${imperial.value} ${imperial.unit}`;
      return value >= 1000 ? formatKm(value) : `${Math.round(value)} m`;
    }
    case WORKOUT_DURATION_TYPE.REPS:
      return `×${Math.round(value)}`;
    case WORKOUT_DURATION_TYPE.CALORIES:
      return `${Math.round(value)} kcal`;
    case WORKOUT_DURATION_TYPE.HR_BELOW:
      return `< ${Math.round(value)} bpm`;
    case WORKOUT_DURATION_TYPE.HR_ABOVE:
      return `> ${Math.round(value)} bpm`;
    default:
      return null;
  }
}

/** Colour role of each step type, from the theme's chart palette */
export const STEP_TONE: Record<WORKOUT_STEP_TYPE, string> = {
  [WORKOUT_STEP_TYPE.WARMUP]: 'var(--chart-3)',
  [WORKOUT_STEP_TYPE.COOLDOWN]: 'var(--chart-5)',
  [WORKOUT_STEP_TYPE.INTERVAL_ACTIVE]: 'var(--chart-1)',
  [WORKOUT_STEP_TYPE.INTERVAL_REST]: 'var(--chart-2)',
  [WORKOUT_STEP_TYPE.STEADY]: 'var(--chart-4)',
  [WORKOUT_STEP_TYPE.REPEAT]: 'var(--chart-6)',
  [WORKOUT_STEP_TYPE.FREE]: 'var(--muted-foreground)',
};
