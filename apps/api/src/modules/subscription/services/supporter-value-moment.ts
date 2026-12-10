import { SupporterValueMoment } from '@openathlete/shared';

import { PrismaService } from '../../prisma/services/prisma.service';

const DAY = 24 * 60 * 60 * 1000;

/** One support card every 30 days at most, counted from the last one closed */
export const VALUE_CARD_INTERVAL_DAYS = 30;
/** A moment older than this is not one any more: no card for old news */
export const VALUE_MOMENT_FRESH_DAYS = 30;
export const VALUE_MOMENT_WATCH_SESSIONS = 10;
/** Days after sign-up when regular use counts as a moment */
export const VALUE_MOMENT_ACTIVE_AFTER_DAYS = 30;
export const VALUE_MOMENT_ACTIVE_DAYS = 8;

/** When each moment was reached; null: not (yet, or not recently) */
export type ValueMomentsReachedAt = Record<SupporterValueMoment, Date | null>;

/**
 * The moment to show a support card for at `now`: the first one reached
 * since the last card was closed, if that was at least 30 days ago and the
 * moment is recent. Moments reached before a card was closed are spent.
 */
export function pendingValueMoment({
  now,
  lastCardAt,
  reachedAt,
}: {
  now: Date;
  lastCardAt: Date | null;
  reachedAt: ValueMomentsReachedAt;
}): SupporterValueMoment | null {
  if (
    lastCardAt &&
    now.getTime() - lastCardAt.getTime() < VALUE_CARD_INTERVAL_DAYS * DAY
  ) {
    return null;
  }
  const due = (Object.keys(reachedAt) as SupporterValueMoment[])
    .map((moment) => ({ moment, at: reachedAt[moment] }))
    .filter(
      (m): m is { moment: SupporterValueMoment; at: Date } =>
        m.at !== null &&
        m.at <= now &&
        now.getTime() - m.at.getTime() <= VALUE_MOMENT_FRESH_DAYS * DAY &&
        (!lastCardAt || m.at > lastCardAt),
    )
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  return due[0]?.moment ?? null;
}

/** Days with at least one activity, as UTC days (the training load's buckets) */
export function activeDays(startDates: Date[]): number {
  return new Set(startDates.map((date) => date.toISOString().slice(0, 10)))
    .size;
}

/**
 * When the user reached each moment, read from the database:
 * - import_done: the history came in, as the lifecycle email (IMPORT_DONE)
 *   has it: the provider said so, or a day after connecting, with at least
 *   one activity;
 * - watch_sessions_10: the 10th distinct session sent to a watch;
 * - active_30d: 30 days after sign-up, with 8 active days in those 30.
 */
export async function valueMomentsReachedAt(
  prisma: PrismaService,
  userId: number,
  createdAt: Date,
  now: Date,
): Promise<ValueMomentsReachedAt> {
  const athlete = await prisma.athlete.findUnique({
    where: { userId },
    select: {
      athleteId: true,
      providerAccounts: {
        select: { createdAt: true, fullImportCompletedAt: true },
      },
    },
  });
  if (!athlete) {
    return { import_done: null, watch_sessions_10: null, active_30d: null };
  }
  const { athleteId } = athlete;

  const historyIn = athlete.providerAccounts
    .map(
      (p) => p.fullImportCompletedAt ?? new Date(p.createdAt.getTime() + DAY),
    )
    .sort((a, b) => a.getTime() - b.getTime())[0];
  const importDone =
    historyIn &&
    (await prisma.event.count({
      where: { athleteId, type: 'ACTIVITY' },
      take: 1,
    })) > 0
      ? historyIn
      : null;

  // A session sent to two watches, or sent again after a change, counts once
  const [tenth] = await prisma.providerWorkoutExport.groupBy({
    by: ['workoutId'],
    where: { athleteId, status: 'success' },
    _min: { createdAt: true },
    orderBy: { _min: { createdAt: 'asc' } },
    skip: VALUE_MOMENT_WATCH_SESSIONS - 1,
    take: 1,
  });

  const monthIn = new Date(
    createdAt.getTime() + VALUE_MOMENT_ACTIVE_AFTER_DAYS * DAY,
  );
  let active: Date | null = null;
  // Only read the month's activities while the moment can still be fresh
  if (
    monthIn <= now &&
    now.getTime() - monthIn.getTime() <= VALUE_MOMENT_FRESH_DAYS * DAY
  ) {
    const activities = await prisma.event.findMany({
      where: {
        athleteId,
        type: 'ACTIVITY',
        startDate: { gte: createdAt, lt: monthIn },
      },
      select: { startDate: true },
    });
    if (
      activeDays(activities.map((a) => a.startDate)) >= VALUE_MOMENT_ACTIVE_DAYS
    ) {
      active = monthIn;
    }
  }

  return {
    import_done: importDone,
    watch_sessions_10: tenth?._min.createdAt ?? null,
    active_30d: active,
  };
}
