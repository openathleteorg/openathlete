import { StatisticsLoadDto } from '@openathlete/shared';

export type MonotonyWeek = StatisticsLoadDto['weeks'][number];

/**
 * Foster's often-quoted line: shown for reference, never as a verdict, since
 * it comes from a small study (the comparison with the athlete's own weeks
 * decides what is high)
 */
export const FOSTER_MONOTONY_REFERENCE = 2;

/** What the latest week says, in plain words and without advice */
export type MonotonyReading =
  | 'no-load'
  | 'even'
  | 'high-both'
  | 'high-monotony'
  | 'high-strain'
  | 'usual'
  | 'new';

export function monotonyReading(week: MonotonyWeek): MonotonyReading {
  if (week.load === 0) return 'no-load';
  if (week.monotony === null) return 'even';
  if (!week.compared) return 'new';
  if (week.highMonotony && week.highStrain) return 'high-both';
  if (week.highMonotony) return 'high-monotony';
  if (week.highStrain) return 'high-strain';
  return 'usual';
}

/** The seven days of a week, as dates for the axis of the daily bars */
export function weekDays(week: MonotonyWeek) {
  const monday = Date.parse(`${week.start}T00:00:00Z`);
  return week.loads.map((load, day) => ({
    date: new Date(monday + day * 24 * 3600 * 1000).toISOString().slice(0, 10),
    load,
  }));
}

/** One row a week for the evolution charts: flagged weeks apart */
export function evolutionRows(weeks: MonotonyWeek[]) {
  return weeks.map((week) => ({
    start: week.start,
    monotony: week.highMonotony ? null : week.monotony,
    monotonyHigh: week.highMonotony ? week.monotony : null,
    strain: week.highStrain ? null : week.strain,
    strainHigh: week.highStrain ? week.strain : null,
  }));
}
