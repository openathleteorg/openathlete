import { SUPPORTER_GAUGE_FROM, TransparencyDto } from '@openathlete/shared';

import {
  addDaysToDateKey,
  startOfZonedDay,
  zonedClock,
} from 'src/common/utils/time-zone';

import { SupporterLine } from '../emails/templates/lifecycle/supporter-bar';

const DAY = 24 * 3_600_000;

/** The Monday email goes out from 7:00, the athlete's time */
export const WEEKLY_HOUR = 7;
/** A late run (after a restart) still sends until 11:59, never later */
export const WEEKLY_LAST_HOUR = 11;
/** Without activity or planned session for that long, the email stops */
export const INACTIVE_AFTER = 21 * DAY;
/** The Supporter bar shows one week in this many, at most */
export const SUPPORTER_BAR_EVERY = 4;

/**
 * The Monday (YYYY-MM-DD, local) whose email is due at `now` in `timeZone`,
 * or null outside Monday morning.
 */
export function dueMonday(now: Date, timeZone: string): string | null {
  const { date, hour } = zonedClock(now, timeZone);
  if (new Date(`${date}T00:00:00Z`).getUTCDay() !== 1) return null;
  if (hour < WEEKLY_HOUR || hour > WEEKLY_LAST_HOUR) return null;
  return date;
}

export interface Range {
  from: Date;
  to: Date;
}

/**
 * The weeks around `monday`, from local midnight to local midnight: a week
 * that crosses a change of time lasts 167 or 169 hours.
 */
export function weeksAround(monday: string, timeZone: string) {
  const start = (offset: number) =>
    startOfZonedDay(addDaysToDateKey(monday, offset), timeZone);
  return {
    /** The week the email recaps */
    past: { from: start(-7), to: start(0) },
    /** The one before, to compare */
    previous: { from: start(-14), to: start(-7) },
    /** The week the email shows to come */
    next: { from: start(0), to: start(7) },
  } satisfies Record<string, Range>;
}

/** Weeks since the epoch, the same count wherever the Monday falls */
export function weekIndex(monday: string): number {
  return Math.floor(Date.parse(`${monday}T00:00:00Z`) / (7 * DAY));
}

/**
 * Whether this week's email carries the Supporter bar: one week in four,
 * each person on their own week so the asks don't all fall together.
 */
export function showsSupporterBar(monday: string, userId: number): boolean {
  return (weekIndex(monday) + userId) % SUPPORTER_BAR_EVERY === 0;
}

/**
 * What the Supporter bar says. With enough Supporters, how far they are
 * from the goal. Before, a count near zero would say the project is
 * fragile: the bar shows the share of the running costs they cover (the
 * first funding tier) instead, and nothing when that share is unknown.
 */
export function supporterLine(
  funding: Pick<TransparencyDto, 'supporters' | 'tiers'>,
  url: string,
): SupporterLine | null {
  const { count, goal } = funding.supporters;
  if (count >= SUPPORTER_GAUGE_FROM) return { count, goal, url };
  const coverage = funding.tiers?.[0];
  return coverage === undefined ? null : { coverage, url };
}

/**
 * Still worth an email: an activity or a planned session in the last three
 * weeks, or a session planned for the week to come.
 */
export function isStillTraining(
  now: Date,
  lastActivityAt: Date | null,
  lastPlannedAt: Date | null,
): boolean {
  const since = now.getTime() - INACTIVE_AFTER;
  return (
    (lastActivityAt !== null && lastActivityAt.getTime() >= since) ||
    (lastPlannedAt !== null && lastPlannedAt.getTime() >= since)
  );
}

/**
 * Weeks in a row with an activity, ending with the week before `monday`.
 * `weeks` holds the local Monday (YYYY-MM-DD) of every week with one.
 */
export function weekStreak(weeks: ReadonlySet<string>, monday: string): number {
  let streak = 0;
  for (
    let week = addDaysToDateKey(monday, -7);
    weeks.has(week);
    week = addDaysToDateKey(week, -7)
  ) {
    streak++;
  }
  return streak;
}

/**
 * Records in the order the email tells them: the longest effort of each
 * sport first, then the rest by length. One fast 10 km beats every shorter
 * distance, and would push a ride's record out of sight.
 */
export function orderRecords<
  T extends {
    family: string;
    distance: number | null;
    duration: number | null;
  },
>(records: T[]): T[] {
  const length = (record: T) => record.distance ?? record.duration ?? 0;
  const sorted = [...records].sort((a, b) => length(b) - length(a));
  const firsts = sorted.filter(
    (record, index) =>
      sorted.findIndex((other) => other.family === record.family) === index,
  );
  return [...firsts, ...sorted.filter((record) => !firsts.includes(record))];
}
