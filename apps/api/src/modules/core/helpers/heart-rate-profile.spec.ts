import { MetricType } from '@openathlete/database';

import {
  DERIVED_HR_MAX_NOTES,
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

const JOB_DATE = new Date('2026-12-11T00:00:00Z');
const DAY_MS = 86400000;

function metricPrisma(options: {
  existingHrMax?: { athleteMetricId: number } | null;
  dailyValues?: number[];
  /** When true, the first stored row lands on the job day itself. */
  includeJobDay?: boolean;
}) {
  const offset = options.includeJobDay ? 0 : 1;
  return {
    athleteMetric: {
      findFirst: jest.fn().mockResolvedValue(options.existingHrMax ?? null),
      findMany: jest.fn().mockResolvedValue(
        (options.dailyValues ?? []).map((value, index) => ({
          value,
          date: new Date(JOB_DATE.getTime() - (index + offset) * DAY_MS),
        })),
      ),
    },
  };
}

describe('deriveMissingHrMax', () => {
  const date = JOB_DATE;
  // Fourteen days of plausible daily maxima, the highest being 185.
  const fourteenDays = [
    178, 185, 180, 176, 182, 179, 181, 174, 183, 177, 184, 175, 180, 172,
  ];

  it('derives HR max from the highest recent daily maximum when the athlete has none', async () => {
    const prisma = metricPrisma({
      existingHrMax: null,
      dailyValues: fourteenDays,
    });
    const result = await deriveMissingHrMax(prisma as never, 1, date, [
      { type: MetricType.HR_REST, value: 52 },
    ]);
    expect(result).toContainEqual({
      type: MetricType.HR_MAX,
      value: 185,
      notes: DERIVED_HR_MAX_NOTES,
    });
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

  it('does not derive on a first sync carrying a single day', async () => {
    // The first import stores one day at a time: one day is not evidence.
    const prisma = metricPrisma({ existingHrMax: null, dailyValues: [] });
    const metrics = [
      { type: MetricType.HR_MAX_DAILY, value: 188 },
      { type: MetricType.HR_REST, value: 52 },
    ];
    const result = await deriveMissingHrMax(prisma as never, 1, date, metrics);
    expect(result).toBe(metrics);
    expect(
      result.find((metric) => metric.type === MetricType.HR_MAX),
    ).toBeUndefined();
  });

  it('does not derive before enough days of evidence have accumulated', async () => {
    // Thirteen days: one short of the minimum.
    const prisma = metricPrisma({
      existingHrMax: null,
      dailyValues: fourteenDays.slice(0, 13),
    });
    const metrics = [{ type: MetricType.HR_REST, value: 52 }];
    const result = await deriveMissingHrMax(prisma as never, 1, date, metrics);
    expect(result).toBe(metrics);
    expect(
      result.find((metric) => metric.type === MetricType.HR_MAX),
    ).toBeUndefined();
  });

  it('ignores daily maxima above the plausibility ceiling', async () => {
    // One 230 bpm optical spike among fourteen days: excluded, leaving
    // fourteen valid days — the highest plausible one is derived, not the spike.
    const prisma = metricPrisma({
      existingHrMax: null,
      dailyValues: [230, ...fourteenDays],
    });
    const result = await deriveMissingHrMax(prisma as never, 1, date, [
      { type: MetricType.HR_REST, value: 52 },
    ]);
    expect(result).toContainEqual({
      type: MetricType.HR_MAX,
      value: 185,
      notes: DERIVED_HR_MAX_NOTES,
    });
  });

  it('does not derive when the spike leaves too few valid days', async () => {
    // Thirteen plausible days plus a spike: the spike is ignored, leaving
    // thirteen valid days — one short of the minimum.
    const prisma = metricPrisma({
      existingHrMax: null,
      dailyValues: [230, ...fourteenDays.slice(0, 13)],
    });
    const metrics = [{ type: MetricType.HR_REST, value: 52 }];
    const result = await deriveMissingHrMax(prisma as never, 1, date, metrics);
    expect(result).toBe(metrics);
  });

  it('does not count a batch daily maximum above the plausibility ceiling', async () => {
    // Thirteen stored days plus a 230 bpm batch spike: the spike is ignored,
    // leaving thirteen valid days — one short of the minimum.
    const prisma = metricPrisma({
      existingHrMax: null,
      dailyValues: fourteenDays.slice(0, 13),
    });
    const metrics = [
      { type: MetricType.HR_MAX_DAILY, value: 230 },
      { type: MetricType.HR_REST, value: 52 },
    ];
    const result = await deriveMissingHrMax(prisma as never, 1, date, metrics);
    expect(result).toBe(metrics);
    expect(
      result.find((metric) => metric.type === MetricType.HR_MAX),
    ).toBeUndefined();
  });

  it('derives when the batch daily maximum completes the fourteenth day', async () => {
    // Thirteen stored days plus a plausible batch maximum of 190 — the
    // highest of the window — make up the fourteenth day of evidence.
    const prisma = metricPrisma({
      existingHrMax: null,
      dailyValues: fourteenDays.slice(0, 13),
    });
    const result = await deriveMissingHrMax(prisma as never, 1, date, [
      { type: MetricType.HR_MAX_DAILY, value: 190 },
      { type: MetricType.HR_REST, value: 52 },
    ]);
    expect(result).toContainEqual({
      type: MetricType.HR_MAX,
      value: 190,
      notes: DERIVED_HR_MAX_NOTES,
    });
  });

  it('does not count a re-imported day twice', async () => {
    // Thirteen distinct days are stored, the job day among them: the batch
    // re-carrying that day must not push the evidence count to fourteen.
    const prisma = metricPrisma({
      existingHrMax: null,
      dailyValues: fourteenDays.slice(0, 13),
      includeJobDay: true,
    });
    const metrics = [
      { type: MetricType.HR_MAX_DAILY, value: 190 },
      { type: MetricType.HR_REST, value: 52 },
    ];
    const result = await deriveMissingHrMax(prisma as never, 1, date, metrics);
    expect(result).toBe(metrics);
    expect(
      result.find((metric) => metric.type === MetricType.HR_MAX),
    ).toBeUndefined();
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
    const prisma = metricPrisma({
      existingHrMax: null,
      dailyValues: fourteenDays,
    });
    const metrics = [{ type: MetricType.HR_REST, value: 52 }];
    const result = await deriveMissingHrMax(prisma as never, 1, date, metrics);
    expect(metrics).toHaveLength(1);
    expect(result).not.toBe(metrics);
    expect(result).toContainEqual({
      type: MetricType.HR_MAX,
      value: 185,
      notes: DERIVED_HR_MAX_NOTES,
    });
  });
});
