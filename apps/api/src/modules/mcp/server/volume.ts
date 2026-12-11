import { addDaysToDateKey } from 'src/common/utils/time-zone';
import { activityDayStart } from 'src/modules/core/helpers/training-load';

import { ToolError } from './context';
import { localRange } from './dates';

export const VOLUME_PERIODS = ['week', 'month', 'year'] as const;
export const VOLUME_GROUPS = ['sport', 'equipment', 'none'] as const;
export type VolumePeriod = (typeof VOLUME_PERIODS)[number];
export type VolumeGroupBy = (typeof VOLUME_GROUPS)[number];

export type VolumeActivity = {
  startDate: Date;
  sport: string;
  movingTime: number;
  distance: number;
  elevationGain: number;
  equipment: { equipmentId: number; name: string } | null;
};

type Window = { from: string; to: string; timeZone: string };

const MAX_YEARS = { month: 5, year: 20 } as const;

const round = (value: number, digits = 0) =>
  Math.round(value * 10 ** digits) / 10 ** digits;

function addYears(date: string, years: number) {
  return `${Number(date.slice(0, 4)) + years}${date.slice(4)}`;
}

/**
 * The instants of the range, refusing ranges too long for the period:
 * a year by week, 5 years by month, 20 years by year.
 */
export function checkVolumeRange(
  from: string,
  to: string,
  timeZone: string,
  period: VolumePeriod,
) {
  if (period === 'week') return localRange(from, to, timeZone, 366);
  const years = MAX_YEARS[period];
  if (to >= from && to >= addYears(from, years)) {
    throw new ToolError(
      period === 'month'
        ? `By month, at most ${years} years at a time: split the range, or ask by year.`
        : `By year, at most ${years} years at a time: split the range in several calls.`,
    );
  }
  return localRange(from, to, timeZone, Number.POSITIVE_INFINITY);
}

/** First day of the period holding a date, both YYYY-MM-DD */
function periodStart(date: string, period: VolumePeriod) {
  if (period === 'year') return `${date.slice(0, 4)}-01-01`;
  if (period === 'month') return `${date.slice(0, 7)}-01`;
  const weekday = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
  return addDaysToDateKey(date, -weekday);
}

function nextPeriod(start: string, period: VolumePeriod) {
  if (period === 'week') return addDaysToDateKey(start, 7);
  const next = new Date(`${start}T00:00:00Z`);
  if (period === 'month') next.setUTCMonth(next.getUTCMonth() + 1);
  else next.setUTCFullYear(next.getUTCFullYear() + 1);
  return next.toISOString().slice(0, 10);
}

type Totals = {
  activities: number;
  seconds: number;
  meters: number;
  elevation: number;
};

const empty = (): Totals => ({
  activities: 0,
  seconds: 0,
  meters: 0,
  elevation: 0,
});

function add(totals: Totals, activity: VolumeActivity) {
  totals.activities += 1;
  totals.seconds += activity.movingTime;
  totals.meters += activity.distance;
  totals.elevation += activity.elevationGain;
}

type GroupTotals = {
  activities: number;
  hours: number;
  km: number;
  elevationGainM: number;
};

export type VolumeRow = {
  weekStart?: string;
  month?: string;
  year?: string;
  from?: string;
  to?: string;
  hours: number;
  activities: number;
  km?: number;
  elevationGainM?: number;
  bySport?: ({ sport: string } & GroupTotals)[];
  byEquipment?: ({ equipmentId: number | null; name: string } & GroupTotals)[];
};

const present = (totals: Totals): GroupTotals => ({
  activities: totals.activities,
  hours: round(totals.seconds / 3600, 1),
  km: round(totals.meters / 1000, 1),
  elevationGainM: round(totals.elevation),
});

const label = (start: string, period: VolumePeriod) =>
  period === 'week'
    ? { weekStart: start }
    : period === 'month'
      ? { month: start.slice(0, 7) }
      : { year: start.slice(0, 4) };

function partialSpan(start: string, window: Window, period: VolumePeriod) {
  if (period === 'week') return {};
  const end = addDaysToDateKey(nextPeriod(start, period), -1);
  if (start >= window.from && end <= window.to) return {};
  return {
    from: start < window.from ? window.from : start,
    to: end > window.to ? window.to : end,
  };
}

const groupKey = (activity: VolumeActivity, groupBy: VolumeGroupBy) =>
  groupBy === 'sport'
    ? activity.sport
    : groupBy === 'equipment'
      ? String(activity.equipment?.equipmentId ?? '')
      : '';

function presentGroups(
  groups: Map<string, { totals: Totals; first: VolumeActivity }>,
  groupBy: VolumeGroupBy,
) {
  const sorted = [...groups.values()].sort(
    (a, b) => b.totals.seconds - a.totals.seconds,
  );
  if (groupBy === 'sport') {
    return {
      bySport: sorted.map(({ totals, first }) => ({
        sport: first.sport,
        ...present(totals),
      })),
    };
  }
  if (groupBy === 'equipment') {
    return {
      byEquipment: sorted.map(({ totals, first }) => ({
        equipmentId: first.equipment?.equipmentId ?? null,
        name: first.equipment?.name ?? 'No equipment',
        ...present(totals),
      })),
    };
  }
  const total = sorted[0]?.totals ?? empty();
  const { km, elevationGainM } = present(total);
  return { km, elevationGainM };
}

/**
 * Volume per week, month or year of the range, every period listed even
 * without activities, each activity counted on the athlete's local day.
 */
export function summarizeVolume(
  activities: VolumeActivity[],
  window: Window,
  period: VolumePeriod,
  groupBy: VolumeGroupBy,
) {
  const periods = new Map<
    string,
    Map<string, { totals: Totals; first: VolumeActivity }>
  >();
  const { from, to, timeZone } = window;
  for (
    let start = periodStart(from, period);
    start <= to;
    start = nextPeriod(start, period)
  ) {
    periods.set(start, new Map());
  }
  for (const activity of activities) {
    const day = activityDayStart(activity.startDate, timeZone)
      .toISOString()
      .slice(0, 10);
    const start = periodStart(day, period);
    const groups = periods.get(start) ?? new Map();
    periods.set(start, groups);
    const key = groupKey(activity, groupBy);
    const group = groups.get(key) ?? { totals: empty(), first: activity };
    add(group.totals, activity);
    groups.set(key, group);
  }

  const rows = [...periods.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([start, groups]): VolumeRow => {
      const all = [...groups.values()].map((group) => group.totals);
      return {
        ...label(start, period),
        ...partialSpan(start, window, period),
        hours: round(all.reduce((sum, t) => sum + t.seconds, 0) / 3600, 1),
        activities: all.reduce((sum, t) => sum + t.activities, 0),
        ...presentGroups(groups, groupBy),
      };
    });
  const key =
    period === 'week' ? 'weeks' : period === 'month' ? 'months' : 'years';
  return { [key]: rows } as Partial<
    Record<'weeks' | 'months' | 'years', VolumeRow[]>
  >;
}
