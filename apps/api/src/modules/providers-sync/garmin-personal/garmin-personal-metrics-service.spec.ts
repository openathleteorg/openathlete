import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { GarminPersonalError } from './garmin-personal-client';
import {
  GarminPersonalMetricsService,
  PersonalMetricsJob,
} from './garmin-personal-metrics-service';

// The daily-metric mapping is orthogonal to the sleep-night orchestration under
// test, so stub it: the dataset loop then runs deterministically regardless of
// the recorded fixtures' exact shape. buildPersonalNight stays REAL — the night
// assertions rely on it producing a genuine night from the recorded fixtures.
jest.mock('./garmin-personal-health.mapper', () => ({
  mapPersonalHealth: jest.fn(() => ({ invalid: false, metrics: [] })),
}));

// The cipher is stubbed too: run() decrypts the connection credentials, and we
// only need decrypt() to hand back a known, valid set. This keeps the test free
// of any real crypto and of the encrypted-credentials plumbing.
jest.mock('./garmin-personal-cipher', () => ({
  GarminPersonalCipher: jest.fn().mockImplementation(() => ({
    decrypt: jest.fn(() =>
      JSON.stringify({
        apiKey: 'api-key',
        token: 'token',
        // Well ahead of now+1h so run() does not attempt a token renewal.
        expiresAt: Date.now() + 7_200_000,
      }),
    ),
    encrypt: jest.fn((_athleteId: number, value: string) => value),
  })),
}));

const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(__dirname, 'fixtures', name), 'utf8'));
const recordedSleep = fixture('night-sleep.json');
const recordedHeartRate = fixture('night-heart-rate.json');
const recordedPreviousHeartRate = fixture('night-heart-rate-previous.json');
const recordedHrv = fixture('night-hrv.json');

const JOB: PersonalMetricsJob = {
  connectionId: 12,
  batchId: 'batch-1',
  date: '2026-12-19',
  version: 1,
};
const PREVIOUS_DAY = '2026-12-18';
const SLEEP_PATH = '/sleep-service/sleep/dailySleep';
const HEART_RATE_PATH = '/wellness-service/wellness/dailyHeartRate';

const recordedDto = (recordedSleep.dailySleepDTO ?? recordedSleep) as {
  sleepStartTimestampGMT: number;
  sleepEndTimestampGMT: number;
};
const WINDOW = {
  startAt: new Date(recordedDto.sleepStartTimestampGMT),
  endAt: new Date(recordedDto.sleepEndTimestampGMT),
};

type HarnessOverrides = {
  /** A night already stored for this (athlete, date, GARMIN) key. */
  existingNight?: unknown;
  /** Error the previous-day heart-rate fetch should throw. */
  previousDayError?: GarminPersonalError;
  /** Error the night save should throw. */
  saveError?: Error;
  /** The athlete also connected Garmin officially. */
  officialAccount?: boolean;
};

type MetricsServiceNew = new (
  ...args: unknown[]
) => GarminPersonalMetricsService;

function harness(overrides: HarnessOverrides = {}) {
  const connection = {
    id: JOB.connectionId,
    athleteId: 1,
    // cipher.decrypt() is stubbed above and ignores this value.
    encryptedCredentials: 'encrypted-placeholder',
    metrics: true,
    status: 'active',
    version: JOB.version,
  };

  const metricDayUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
  const prisma = {
    garminPersonalConnection: {
      findUnique: jest.fn().mockResolvedValue(connection),
      count: jest.fn().mockResolvedValue(1),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    providerAccount: {
      findFirst: jest
        .fn()
        .mockResolvedValue(
          overrides.officialAccount ? { providerAccountId: 3 } : null,
        ),
    },
    garminPersonalMetricDay: {
      updateMany: metricDayUpdateMany,
      count: jest.fn().mockResolvedValue(1),
    },
    $transaction: jest.fn(),
  };

  const clientGet = jest.fn(
    async (
      _creds: unknown,
      path: string,
      params?: { date?: string },
    ): Promise<unknown> => {
      if (path === SLEEP_PATH) return recordedSleep;
      if (path === HEART_RATE_PATH) {
        if (params?.date === PREVIOUS_DAY) {
          if (overrides.previousDayError) throw overrides.previousDayError;
          return recordedPreviousHeartRate;
        }
        return recordedHeartRate;
      }
      if (path.startsWith('/hrv-service/hrv/')) return recordedHrv;
      return {}; // bodyBattery / daily / maxmet — mapping is stubbed above.
    },
  );
  const client = { get: clientGet, authorize: jest.fn() };

  const config = {
    get: jest.fn((key: string) =>
      key === 'GARMIN_PERSONAL_API_ENABLED' ? true : undefined,
    ),
    getOrThrow: jest.fn((key: string) =>
      key === 'HASH_PEPPER' ? 'test-pepper' : undefined,
    ),
  };
  const processing = {
    addTrainingLoadRecalcJob: jest.fn().mockResolvedValue(undefined),
  };
  const sleepNights = {
    find: jest.fn().mockResolvedValue(overrides.existingNight ?? null),
    save: jest.fn().mockImplementation(async () => {
      if (overrides.saveError) throw overrides.saveError;
    }),
  };

  // Direct instantiation with mocks bypasses the NestJS DI constructor typing;
  // store() persists the day's metrics and is out of scope for these tests.
  const service = new (
    GarminPersonalMetricsService as unknown as MetricsServiceNew
  )(prisma, client, config, undefined, processing, sleepNights);
  jest
    .spyOn(service as unknown as { store: () => Promise<unknown> }, 'store')
    .mockResolvedValue(true);

  return { service, clientGet, sleepNights, metricDayUpdateMany };
}

/** The status(es) the day-completion writeMany carried, if any. */
const completionStatuses = (metricDayUpdateMany: jest.Mock): string[] =>
  metricDayUpdateMany.mock.calls
    .map((call) => (call[0] as { data?: { status?: string } })?.data?.status)
    .filter(
      (status): status is string =>
        status === 'completed' || status === 'partial',
    );

describe('Garmin Personal metrics — sleep-night orchestration', () => {
  it('saves the built night and completes the day', async () => {
    const { service, sleepNights, metricDayUpdateMany } = harness();
    await expect(service.run(JOB)).resolves.toBeDefined();
    expect(sleepNights.save).toHaveBeenCalledTimes(1);
    const [athleteId, , night] = sleepNights.save.mock.calls[0] as [
      number,
      unknown,
      { heartRate?: unknown[] },
    ];
    expect(athleteId).toBe(1);
    expect(night.heartRate?.length ?? 0).toBeGreaterThan(0);
    expect(completionStatuses(metricDayUpdateMany)).toContain('completed');
  });

  it('keeps the day completed when the night save fails', async () => {
    const { service, sleepNights, metricDayUpdateMany } = harness({
      saveError: new Error('db down'),
    });
    await expect(service.run(JOB)).resolves.toBeDefined();
    expect(sleepNights.save).toHaveBeenCalledTimes(1);
    expect(completionStatuses(metricDayUpdateMany)).toContain('completed');
  });

  it('does not save a half-curve night when the previous day is rate limited', async () => {
    const { service, sleepNights } = harness({
      previousDayError: new GarminPersonalError('rate_limited'),
    });
    await service.run(JOB);
    expect(sleepNights.save).not.toHaveBeenCalled();
  });

  it('leaves an official night (with a stage timeline) untouched', async () => {
    const { service, sleepNights } = harness({
      existingNight: {
        stages: [{ startAt: '2026-12-19T03:51:00.000Z', level: 1 }],
        heartRate: [[1797653400, 58]],
      },
    });
    await service.run(JOB);
    expect(sleepNights.save).not.toHaveBeenCalled();
  });

  it('skips the previous-day re-fetch when the stored night is already complete', async () => {
    const { service, sleepNights, clientGet } = harness({
      existingNight: { stages: null, heartRate: [[1797653400, 58]], ...WINDOW },
    });
    await service.run(JOB);
    expect(sleepNights.save).not.toHaveBeenCalled();
    const refetchedPrevious = clientGet.mock.calls.some(
      (call) =>
        call[1] === HEART_RATE_PATH &&
        (call[2] as { date?: string } | undefined)?.date === PREVIOUS_DAY,
    );
    expect(refetchedPrevious).toBe(false);
  });

  it('replaces a stored night whose window Garmin moved', async () => {
    const { service, sleepNights } = harness({
      existingNight: {
        stages: null,
        heartRate: [[1797653400, 58]],
        ...WINDOW,
        endAt: new Date(WINDOW.endAt.getTime() - 60_000),
      },
    });
    await service.run(JOB);
    expect(sleepNights.save).toHaveBeenCalledTimes(1);
  });

  it('leaves the nights to the official connection when there is one', async () => {
    const { service, sleepNights } = harness({ officialAccount: true });
    await service.run(JOB);
    expect(sleepNights.save).not.toHaveBeenCalled();
  });
});
