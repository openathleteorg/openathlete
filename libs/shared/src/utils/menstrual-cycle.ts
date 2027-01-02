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

/**
 * How long a period without a last day is taken to last. It is either still
 * going on or was never ended, and nobody can tell which: past this it says
 * nothing any more about bleeding, and the next period can start. FIGO calls
 * more than 8 days prolonged, so this leaves some room.
 */
export const MENSTRUAL_OPEN_PERIOD_DAYS = 10;
/** Past this, a year or a month was mistyped */
export const MENSTRUAL_MAX_PERIOD_DAYS = 60;
/**
 * The last cycle day worth showing: after 90 days without a period, a missing
 * entry or a missing period is likelier than a long cycle
 */
export const MENSTRUAL_MAX_CYCLE_DAY = 90;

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

const addDays = (day: string, days: number): string =>
  new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);

interface PeriodDays {
  startDate: string;
  endDate: string | null;
}

/** The last day a period covers, known or assumed (MENSTRUAL_OPEN_PERIOD_DAYS) */
export const menstrualPeriodLastDay = ({
  startDate,
  endDate,
}: PeriodDays): string =>
  endDate ?? addDays(startDate, MENSTRUAL_OPEN_PERIOD_DAYS - 1);

/** The period that covers `day`, if any */
export const menstrualPeriodOn = <T extends PeriodDays>(
  periods: readonly T[],
  day: string,
): T | undefined =>
  periods.find(
    (period) =>
      period.startDate <= day && day <= menstrualPeriodLastDay(period),
  );

export interface MenstrualCalendarDay {
  /** 1 on the first day of a period */
  cycleDay: number;
  /** Whether a logged period covers the day */
  period: boolean;
}

/**
 * The cycle day of each day from `from` to `to`, by date. Nothing before the
 * first period, after `today` (this never predicts) or past
 * MENSTRUAL_MAX_CYCLE_DAY.
 */
export function menstrualCalendarDays(
  periods: readonly PeriodDays[],
  { from, to, today }: { from: string; to: string; today: string },
): Record<string, MenstrualCalendarDay> {
  const starts = periods.map(({ startDate }) => startDate).sort();
  const last = to < today ? to : today;
  const days: Record<string, MenstrualCalendarDay> = {};
  for (let day = from; day <= last; day = addDays(day, 1)) {
    const start = starts.filter((candidate) => candidate <= day).at(-1);
    if (!start) continue;
    const cycleDay = daysBetween(start, day) + 1;
    if (cycleDay > MENSTRUAL_MAX_CYCLE_DAY) continue;
    days[day] = { cycleDay, period: !!menstrualPeriodOn(periods, day) };
  }
  return days;
}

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
