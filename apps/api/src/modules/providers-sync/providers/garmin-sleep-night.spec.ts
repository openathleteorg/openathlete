import { ProviderAccount, SleepNight } from '@openathlete/database';

import { SleepNightService } from '../../core/services/sleep-night.service';
import { GarminProviderService } from './garmin.provider.service';

// The FIT SDK is ESM, which Jest cannot load
jest.mock('../../core/helpers/activity-file-parser.service', () => ({
  ActivityFileParserService: class {},
}));

type Summary = Record<string, unknown>;
type Saver = {
  saveHealthSummaries(
    account: ProviderAccount,
    summaryType: string,
    summaries: Summary[],
  ): Promise<void>;
};

/** Just what the sleep nights use of Redis and of the sleep_night table */
function setup() {
  const hashes = new Map<string, Map<string, string>>();
  const redis = {
    hset: async (key: string, values: Record<string, number>) => {
      const hash = hashes.get(key) ?? new Map<string, string>();
      for (const [field, value] of Object.entries(values))
        hash.set(field, String(value));
      hashes.set(key, hash);
    },
    hgetall: async (key: string) =>
      Object.fromEntries(hashes.get(key) ?? new Map()),
    expire: async () => 1,
  };
  const rows = new Map<string, SleepNight>();
  const keyOf = (w: { athleteId: number; date: Date; source: string }) =>
    `${w.athleteId}:${w.date.toISOString()}:${w.source}`;
  const prisma = {
    athleteMetric: { upsert: jest.fn() },
    $transaction: jest.fn(),
    sleepNight: {
      findUnique: async ({
        where,
      }: {
        where: { athleteId_date_source: never };
      }) => rows.get(keyOf(where.athleteId_date_source)) ?? null,
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { athleteId_date_source: never };
        create: SleepNight;
        update: Partial<SleepNight>;
      }) => {
        const key = keyOf(where.athleteId_date_source);
        const json = (value: unknown) =>
          value && typeof value === 'object' && !Array.isArray(value)
            ? null
            : value;
        const row = { ...(rows.get(key) ?? create), ...update } as SleepNight;
        row.heartRate = json(row.heartRate) as SleepNight['heartRate'];
        row.stages = json(row.stages) as SleepNight['stages'];
        row.hrv = json(row.hrv) as SleepNight['hrv'];
        rows.set(key, row);
        return row;
      },
      findMany: async ({
        where,
      }: {
        where: { startAt: { lt: Date }; endAt: { gt: Date } };
      }) =>
        [...rows.values()].filter(
          (row) => row.startAt < where.startAt.lt && row.endAt > where.endAt.gt,
        ),
    },
  };
  const service = new GarminProviderService(
    prisma as never,
    { get: jest.fn() } as never,
    { addTrainingLoadRecalcJob: jest.fn() } as never,
    {} as never,
    new SleepNightService(prisma as never, {} as never),
  );
  (service as unknown as { getRedis: () => typeof redis }).getRedis = () =>
    redis;
  const account = {
    athleteId: 7,
    importMetricsEnabled: true,
  } as ProviderAccount;
  const send = (summaryType: string, summaries: Summary[]) =>
    (service as unknown as Saver).saveHealthSummaries(
      account,
      summaryType,
      summaries,
    );
  return { send, night: () => [...rows.values()][0] };
}

// 23:34 to 04:17 in Rome (UTC+1)
const bedtime = Date.UTC(2026, 11, 17, 22, 34) / 1000;
const midnight17 = Date.UTC(2026, 11, 16, 23) / 1000;
const midnight18 = Date.UTC(2026, 11, 17, 23) / 1000;

const sleep = {
  summaryId: 's',
  calendarDate: '2026-12-18',
  startTimeInSeconds: bedtime,
  startTimeOffsetInSeconds: 3600,
  durationInSeconds: 4 * 3600 + 43 * 60,
  validation: 'ENHANCED_TENTATIVE',
  sleepLevelsMap: {
    deep: [{ startTimeInSeconds: bedtime, endTimeInSeconds: bedtime + 3600 }],
  },
};

/** 15-second samples from `from` to `to`, unix seconds */
function daily(
  calendarDate: string,
  midnight: number,
  from: number,
  to: number,
  bpm: (time: number) => number,
) {
  const samples: Record<string, number> = {};
  for (let time = from; time < to; time += 15)
    samples[String(time - midnight)] = bpm(time);
  return {
    summaryId: `d-${calendarDate}`,
    calendarDate,
    startTimeInSeconds: midnight,
    startTimeOffsetInSeconds: 3600,
    timeOffsetHeartRateSamples: samples,
  };
}

const evening = daily(
  '2026-12-17',
  midnight17,
  midnight18 - 3600,
  midnight18,
  () => 58,
);
const morning = (to: number) =>
  daily('2026-12-18', midnight18, midnight18, to, (time) =>
    time >= midnight18 + 3600 && time < midnight18 + 3660 ? 44 : 50,
  );

describe('Garmin sleep nights', () => {
  it('joins the evening and morning dailies that came before the sleep', async () => {
    const { send, night } = setup();
    await send('dailies', [evening, morning(midnight18 + 5 * 3600)]);
    await send('sleeps', [sleep]);

    const saved = night();
    expect(saved.date.toISOString().slice(0, 10)).toBe('2026-12-18');
    // 26 minutes before midnight, 4 h 17 after
    expect(saved.hrCoverage).toBe((26 + 4 * 60 + 17) * 60);
    expect(saved.hrMin).toBe(44);
    expect(saved.hrMinAt).toEqual(new Date((midnight18 + 3600) * 1000));
    expect(saved.stages).toEqual([[0, 3600, 'DEEP']]);
  });

  it('fills in a night saved before its dailies, and their resends', async () => {
    const { send, night } = setup();
    await send('sleeps', [sleep]);
    expect(night().heartRate).toBeNull();

    // The morning daily synced at 2:00, then resent more complete at 8:00
    await send('dailies', [morning(midnight18 + 2 * 3600)]);
    expect(night().hrCoverage).toBe(2 * 3600);
    await send('dailies', [evening, morning(midnight18 + 8 * 3600)]);

    expect(night().hrCoverage).toBe((26 + 4 * 60 + 17) * 60);
    expect(night().stages).toEqual([[0, 3600, 'DEEP']]);
  });

  it('adds the HRV of the night, whichever comes first', async () => {
    const { send, night } = setup();
    const hrv = {
      summaryId: 'h',
      calendarDate: '2026-12-18',
      startTimeInSeconds: bedtime,
      hrvValues: { '300': 32, '600': 41 },
    };
    await send('hrv', [hrv]);
    await send('sleeps', [sleep]);
    expect(night().hrv).toEqual([
      [300, 32],
      [600, 41],
    ]);
  });

  it('keeps the window alone when the watch was off the wrist', async () => {
    const { send, night } = setup();
    await send('sleeps', [{ ...sleep, validation: 'OFF_WRIST' }]);
    expect(night().stages).toBeNull();
    expect(night().endAt).toEqual(
      new Date((bedtime + 4 * 3600 + 43 * 60) * 1000),
    );
  });
});
