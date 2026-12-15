import { MetricType } from '@openathlete/database';

import type { PrismaService } from '../../prisma/services/prisma.service';

const PROFILE_TYPES: string[] = [MetricType.HR_MAX, MetricType.HR_REST];
const DAY_MS = 86400000;
// Window over which a missing HR max is derived from the daily maxima.
const HR_MAX_DERIVATION_WINDOW_DAYS = 90;
// Days of positive daily maxima required before a HR max is derived. The
// first import stores one day at a time, oldest first, so deriving earlier
// could lock in a rest-day maximum (around 120 bpm) for good and
// overestimate every training load.
const HR_MAX_DERIVATION_MIN_DAYS = 14;
// Daily maxima above this are optical-sensor artifacts, not effort maxima;
// the ceiling matches the 220 bpm top of the app's heart-rate zones.
const HR_MAX_DERIVATION_PLAUSIBILITY_CEILING = 220;
// Notes marking a derived HR max so athletes and support can tell it apart
// from a measured one.
export const DERIVED_HR_MAX_NOTES =
  'Derived from the highest daily heart-rate maximum of the last 90 days';

/** Whether the athlete has both an HR max and a resting HR */
export async function hasHeartRateProfile(
  prisma: Pick<PrismaService, 'athleteMetric'>,
  athleteId: number,
): Promise<boolean> {
  const types = await prisma.athleteMetric.findMany({
    where: { athleteId, type: { in: [MetricType.HR_MAX, MetricType.HR_REST] } },
    distinct: ['type'],
    select: { type: true },
  });
  return types.length === PROFILE_TYPES.length;
}

/**
 * Saves metrics a provider sent, and says whether they gave the athlete an
 * HR max and a resting HR for the first time: TRIMP needs both, so the loads
 * are then computed again. A resting HR synced every night after that changes
 * nothing worth a run over every activity.
 */
export async function savingCompletesHeartRateProfile(
  prisma: Pick<PrismaService, 'athleteMetric'>,
  athleteId: number,
  types: string[],
  save: () => Promise<unknown>,
): Promise<boolean> {
  if (!types.some((type) => PROFILE_TYPES.includes(type))) {
    await save();
    return false;
  }
  const before = await hasHeartRateProfile(prisma, athleteId);
  await save();
  return !before && (await hasHeartRateProfile(prisma, athleteId));
}

/**
 * The Garmin Personal API never writes the static HR max profile, so an athlete
 * syncing only through it ends up with a resting HR but no HR max — and TRIMP
 * (training loads) needs both. When the athlete has no HR max of their own,
 * derive one from the highest recent daily maximum so that saving it completes
 * the profile and lets the existing recalculation run. An HR max the athlete
 * already has is never touched.
 *
 * Derivation waits for enough evidence: at least 14 days with a plausible
 * positive daily maximum inside the window. The first import stores one day at
 * a time (oldest first), so deriving from fewer days could lock in a rest-day
 * maximum for good and overestimate every training load. Daily maxima above
 * the plausibility ceiling are treated as sensor artifacts and ignored, and a
 * day already stored is not counted twice.
 */
export async function deriveMissingHrMax(
  prisma: Pick<PrismaService, 'athleteMetric'>,
  athleteId: number,
  date: Date,
  metrics: Array<{ type: MetricType; value: number }>,
): Promise<Array<{ type: MetricType; value: number; notes?: string }>> {
  if (metrics.some((metric) => metric.type === MetricType.HR_MAX))
    return metrics;
  const existing = await prisma.athleteMetric.findFirst({
    where: { athleteId, type: MetricType.HR_MAX },
    select: { athleteMetricId: true },
  });
  if (existing) return metrics;
  const windowStart = new Date(
    date.getTime() - HR_MAX_DERIVATION_WINDOW_DAYS * DAY_MS,
  );
  const daily = await prisma.athleteMetric.findMany({
    where: {
      athleteId,
      type: MetricType.HR_MAX_DAILY,
      date: { gte: windowStart, lte: date },
      value: { gt: 0 },
    },
    select: { value: true, date: true },
  });
  const storedDates = new Set(daily.map((entry) => entry.date.getTime()));
  const values = daily
    .filter((entry) => entry.value <= HR_MAX_DERIVATION_PLAUSIBILITY_CEILING)
    .map((entry) => entry.value);
  // This batch may carry today's daily maximum before it is stored; a day
  // already stored is not counted twice.
  for (const metric of metrics)
    if (
      metric.type === MetricType.HR_MAX_DAILY &&
      metric.value > 0 &&
      metric.value <= HR_MAX_DERIVATION_PLAUSIBILITY_CEILING &&
      !storedDates.has(date.getTime())
    )
      values.push(metric.value);
  if (values.length < HR_MAX_DERIVATION_MIN_DAYS) return metrics;
  return [
    ...metrics,
    {
      type: MetricType.HR_MAX,
      value: Math.max(...values),
      notes: DERIVED_HR_MAX_NOTES,
    },
  ];
}
