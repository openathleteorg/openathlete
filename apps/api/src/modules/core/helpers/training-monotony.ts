import { addUtcDays, getUtcWeekStart, toUtcDateKey } from './training-load';

/** Weeks of the athlete's own past a week is compared with */
export const MONOTONY_HISTORY_WEEKS = 12;
/** Fewer defined weeks than this, and a comparison says nothing */
export const MONOTONY_MIN_HISTORY = 4;

export interface MonotonyWeek {
  /** Monday of the week, YYYY-MM-DD */
  start: string;
  /** Load of each day, Monday first, rest days at 0 */
  loads: number[];
  load: number;
  /**
   * Null when the seven loads are all equal (no training, or the same load
   * every day): the deviation is 0, and the ratio would be infinite
   */
  monotony: number | null;
  strain: number | null;
  /** At least 4 of the 12 weeks before have a value to compare with */
  compared: boolean;
  /** Above every week of the 12 before it that has a value */
  highMonotony: boolean;
  highStrain: boolean;
}

const round = (value: number, digits: number) =>
  Math.round(value * 10 ** digits) / 10 ** digits;

const dayKey = (date: string, offset: number) =>
  toUtcDateKey(addUtcDays(new Date(`${date}T00:00:00Z`), offset));

/**
 * Foster's monotony and strain (Foster 1998) of the seven days from `start`.
 * Loads are read by date key, so the week is the same whatever the server's
 * timezone or a DST change in it.
 */
export function weekMonotony(
  dailyLoads: ReadonlyMap<string, number>,
  start: string,
): Pick<MonotonyWeek, 'start' | 'loads' | 'load' | 'monotony' | 'strain'> {
  // Rounded as the chart shows them, so float noise on an even week cannot
  // turn a deviation of 0 into a huge monotony
  const loads = Array.from({ length: 7 }, (_, day) =>
    round(dailyLoads.get(dayKey(start, day)) ?? 0, 1),
  );
  const load = round(
    loads.reduce((sum, value) => sum + value, 0),
    1,
  );
  if (loads.every((value) => value === loads[0])) {
    return { start, loads, load, monotony: null, strain: null };
  }
  const mean = load / 7;
  // Population deviation (divide by 7, not 6): the seven days are the whole
  // week being described, not a sample drawn from a larger set. The seven-day
  // monotony the load chart showed until now used it too.
  const deviation = Math.sqrt(
    loads.reduce((sum, value) => sum + (value - mean) ** 2, 0) / 7,
  );
  const monotony = mean / deviation;
  return {
    start,
    loads,
    load,
    monotony: round(monotony, 2),
    strain: Math.round(load * monotony),
  };
}

/**
 * The calendar weeks (Monday to Sunday) that end within `from`..`through`,
 * each with its monotony and strain. A week is flagged when its value is
 * above every value of the athlete's 12 weeks before it, the weeks without
 * one aside, from at least 4: the athlete's own history, not a fixed
 * threshold, says what is high. Weeks that start before `firstDay`, the
 * athlete's first load, are left out: the days before it are no data, not
 * rest.
 */
export function monotonyWeeks(
  dailyLoads: ReadonlyMap<string, number>,
  {
    from,
    through,
    firstDay,
  }: { from: string; through: string; firstDay: string | null },
): MonotonyWeek[] {
  if (!firstDay) return [];
  const mondayOf = (date: string) =>
    toUtcDateKey(getUtcWeekStart(new Date(`${date}T00:00:00Z`)));
  // The first whole week of data
  const firstMonday =
    mondayOf(firstDay) === firstDay ? firstDay : dayKey(mondayOf(firstDay), 7);

  const cache = new Map<string, ReturnType<typeof weekMonotony>>();
  const week = (start: string) => {
    let result = cache.get(start);
    if (!result) {
      result = weekMonotony(dailyLoads, start);
      cache.set(start, result);
    }
    return result;
  };

  const weeks: MonotonyWeek[] = [];
  for (
    let start = mondayOf(from);
    dayKey(start, 6) <= through;
    start = dayKey(start, 7)
  ) {
    if (dayKey(start, 6) < from || start < firstMonday) continue;
    const current = week(start);
    const history: { monotony: number; strain: number }[] = [];
    for (let back = 1; back <= MONOTONY_HISTORY_WEEKS; back++) {
      const past = dayKey(start, -7 * back);
      if (past < firstMonday) break;
      const { monotony, strain } = week(past);
      if (monotony !== null && strain !== null) {
        history.push({ monotony, strain });
      }
    }
    const enough = history.length >= MONOTONY_MIN_HISTORY;
    weeks.push({
      ...current,
      compared: enough,
      highMonotony:
        enough &&
        current.monotony !== null &&
        history.every(({ monotony }) => current.monotony! > monotony),
      highStrain:
        enough &&
        current.strain !== null &&
        history.every(({ strain }) => current.strain! > strain),
    });
  }
  return weeks;
}
