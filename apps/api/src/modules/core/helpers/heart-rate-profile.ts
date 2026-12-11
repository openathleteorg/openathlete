import { MetricType } from '@openathlete/database';

import type { PrismaService } from '../../prisma/services/prisma.service';

const PROFILE_TYPES: string[] = [MetricType.HR_MAX, MetricType.HR_REST];
const DAY_MS = 86400000;
// Window over which a missing HR max is derived from the daily maxima.
const HR_MAX_DERIVATION_WINDOW_DAYS = 90;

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
 */
export async function deriveMissingHrMax(
  prisma: Pick<PrismaService, 'athleteMetric'>,
  athleteId: number,
  date: Date,
  metrics: Array<{ type: MetricType; value: number }>,
): Promise<Array<{ type: MetricType; value: number }>> {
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
    select: { value: true },
  });
  const values = daily.map((entry) => entry.value);
  // This batch may carry today's daily maximum before it is stored.
  for (const metric of metrics)
    if (metric.type === MetricType.HR_MAX_DAILY && metric.value > 0)
      values.push(metric.value);
  if (!values.length) return metrics;
  return [...metrics, { type: MetricType.HR_MAX, value: Math.max(...values) }];
}
