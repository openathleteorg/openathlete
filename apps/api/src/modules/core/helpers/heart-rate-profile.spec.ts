import { MetricType } from '@openathlete/database';

import {
  deriveMissingHrMax,
  savingCompletesHeartRateProfile,
} from './heart-rate-profile';

/** A metrics table holding these types, before and after the save */
function setup(before: string[], after: string[]) {
  let saved = false;
  const findMany = jest.fn(async () =>
    (saved ? after : before).map((type) => ({ type })),
  );
  const save = jest.fn(async () => {
    saved = true;
  });
  return { prisma: { athleteMetric: { findMany } } as never, save, findMany };
}

describe('savingCompletesHeartRateProfile', () => {
  it('says so when the save brings the second value', async () => {
    const { prisma, save } = setup(['HR_MAX'], ['HR_MAX', 'HR_REST']);
    expect(
      await savingCompletesHeartRateProfile(prisma, 9, ['HR_REST'], save),
    ).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('stays quiet on the nightly resting HR of a complete profile', async () => {
    const { prisma } = setup(['HR_MAX', 'HR_REST'], ['HR_MAX', 'HR_REST']);
    expect(
      await savingCompletesHeartRateProfile(prisma, 9, ['HR_REST'], jest.fn()),
    ).toBe(false);
  });

  it('stays quiet while a value is still missing', async () => {
    const { prisma } = setup([], ['HR_REST']);
    expect(
      await savingCompletesHeartRateProfile(prisma, 9, ['HR_REST'], jest.fn()),
    ).toBe(false);
  });

  it('reads nothing when the save holds no heart rate profile value', async () => {
    const { prisma, save, findMany } = setup([], []);
    expect(
      await savingCompletesHeartRateProfile(prisma, 9, ['DAILY_STEPS'], save),
    ).toBe(false);
    expect(save).toHaveBeenCalled();
    expect(findMany).not.toHaveBeenCalled();
  });
});

function metricPrisma(options: {
  existingHrMax?: { athleteMetricId: number } | null;
  dailyValues?: number[];
}) {
  return {
    athleteMetric: {
      findFirst: jest.fn().mockResolvedValue(options.existingHrMax ?? null),
      findMany: jest
        .fn()
        .mockResolvedValue(
          (options.dailyValues ?? []).map((value) => ({ value })),
        ),
    },
  };
}

describe('deriveMissingHrMax', () => {
  const date = new Date('2026-12-11T00:00:00Z');

  it('derives HR max from the highest recent daily maximum when the athlete has none', async () => {
    const prisma = metricPrisma({
      existingHrMax: null,
      dailyValues: [178, 185, 180],
    });
    const result = await deriveMissingHrMax(prisma as never, 1, date, [
      { type: MetricType.HR_REST, value: 52 },
    ]);
    expect(result).toContainEqual({ type: MetricType.HR_MAX, value: 185 });
  });

  it('never overwrites an HR max the athlete already has', async () => {
    const prisma = metricPrisma({
      existingHrMax: { athleteMetricId: 9 },
      dailyValues: [190],
    });
    const metrics = [{ type: MetricType.HR_REST, value: 52 }];
    const result = await deriveMissingHrMax(prisma as never, 1, date, metrics);
    expect(result).toBe(metrics);
    expect(prisma.athleteMetric.findMany).not.toHaveBeenCalled();
  });

  it('returns metrics unchanged when there is no daily maximum to derive from', async () => {
    const prisma = metricPrisma({ existingHrMax: null, dailyValues: [] });
    const metrics = [{ type: MetricType.HR_REST, value: 52 }];
    const result = await deriveMissingHrMax(prisma as never, 1, date, metrics);
    expect(result).toBe(metrics);
  });

  it('derives from the daily maximum carried by the batch on a first sync', async () => {
    const prisma = metricPrisma({ existingHrMax: null, dailyValues: [] });
    const result = await deriveMissingHrMax(prisma as never, 1, date, [
      { type: MetricType.HR_MAX_DAILY, value: 188 },
      { type: MetricType.HR_REST, value: 52 },
    ]);
    expect(result).toContainEqual({ type: MetricType.HR_MAX, value: 188 });
  });

  it('does not derive when the batch already carries an HR max', async () => {
    const prisma = metricPrisma({ existingHrMax: null, dailyValues: [190] });
    const metrics = [{ type: MetricType.HR_MAX, value: 195 }];
    const result = await deriveMissingHrMax(prisma as never, 1, date, metrics);
    expect(result).toBe(metrics);
    expect(prisma.athleteMetric.findFirst).not.toHaveBeenCalled();
  });

  it('does not derive an HR max when every daily maximum is zero', async () => {
    const prisma = metricPrisma({ existingHrMax: null, dailyValues: [] });
    const metrics = [
      { type: MetricType.HR_MAX_DAILY, value: 0 },
      { type: MetricType.HR_REST, value: 52 },
    ];
    const result = await deriveMissingHrMax(prisma as never, 1, date, metrics);
    const derived = result.find((metric) => metric.type === MetricType.HR_MAX);
    expect(derived).toBeUndefined();
  });

  it('does not mutate the input metrics array when deriving', async () => {
    const prisma = metricPrisma({ existingHrMax: null, dailyValues: [185] });
    const metrics = [{ type: MetricType.HR_REST, value: 52 }];
    const result = await deriveMissingHrMax(prisma as never, 1, date, metrics);
    expect(metrics).toHaveLength(1);
    expect(result).not.toBe(metrics);
    expect(result).toContainEqual({ type: MetricType.HR_MAX, value: 185 });
  });
});
