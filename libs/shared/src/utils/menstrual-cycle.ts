import { MENSTRUAL_REGULARITY } from '../types/misc/core/menstrual.enum';

const DAY_MS = 86_400_000;

/** Recent complete cycles the length and regularity are read from */
export const MENSTRUAL_CYCLES_CONSIDERED = 6;
/** Below, two lengths that differ say nothing yet */
export const MENSTRUAL_MIN_CYCLES = 3;
/**
 * Most days between the shortest and longest cycle of a regular one. FIGO
 * (2018, doi:10.1002/ijgo.12666) gives 7 or 9 depending on age; the athlete's
 * age is not asked for this, so the wider bound applies.
 */
export const MENSTRUAL_MAX_VARIATION_DAYS = 9;

export interface MenstrualCycleSummary {
  /** 1 on the first day of a period; null before the first one logged */
  cycleDay: number | null;
  /** First day of the current cycle, YYYY-MM-DD */
  currentCycleStart: string | null;
  /** The recent complete cycles, oldest first, in days */
  cycleLengths: number[];
  /** Their mean, rounded to the day; null without a complete cycle */
  averageLength: number | null;
  regularity: MENSTRUAL_REGULARITY;
}

/** Days from one YYYY-MM-DD day to another, whatever the machine's timezone */
const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/**
 * What the logged periods say on `day`. Only first days count: a cycle runs
 * from one to the next, whether or not the end of the period is known. Days
 * are YYYY-MM-DD in the athlete's calendar; periods after `day` are ignored.
 */
export function summarizeMenstrualCycle(
  periodStarts: readonly string[],
  day: string,
): MenstrualCycleSummary {
  const starts = [...new Set(periodStarts)]
    .filter((start) => start <= day)
    .sort();
  const current = starts.at(-1) ?? null;

  const cycleLengths = starts
    .slice(1)
    .map((start, index) => daysBetween(starts[index], start))
    .slice(-MENSTRUAL_CYCLES_CONSIDERED);

  return {
    cycleDay: current === null ? null : daysBetween(current, day) + 1,
    currentCycleStart: current,
    cycleLengths,
    averageLength: cycleLengths.length
      ? Math.round(
          cycleLengths.reduce((sum, length) => sum + length, 0) /
            cycleLengths.length,
        )
      : null,
    regularity: regularityOf(cycleLengths),
  };
}

function regularityOf(lengths: readonly number[]): MENSTRUAL_REGULARITY {
  if (lengths.length < MENSTRUAL_MIN_CYCLES) {
    return MENSTRUAL_REGULARITY.UNKNOWN;
  }
  return Math.max(...lengths) - Math.min(...lengths) <=
    MENSTRUAL_MAX_VARIATION_DAYS
    ? MENSTRUAL_REGULARITY.REGULAR
    : MENSTRUAL_REGULARITY.IRREGULAR;
}
