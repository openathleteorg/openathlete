import { ConfigService } from '@nestjs/config';

import { MetricType, ProviderAccount } from '@openathlete/database';
import type { ApiEnvSchemaType } from '@openathlete/shared';

import { ActivityFileParserService } from '../../core/helpers/activity-file-parser.service';
import { PrismaService } from '../../prisma/services/prisma.service';
import { QueueService } from '../../queue/queue.service';
import { SuuntoMetricRecord } from '../mapping/suunto-health.mapper';
import { SuuntoProviderService } from './suunto.provider.service';

// The FIT SDK is ESM, which Jest cannot load
jest.mock('../../core/helpers/activity-file-parser.service', () => ({
  ActivityFileParserService: class {},
}));

function setup(profileBefore: string[], profileAfter: string[]) {
  const prisma = {
    athleteMetric: {
      upsert: jest.fn(),
      findMany: jest
        .fn()
        .mockResolvedValueOnce(profileBefore.map((type) => ({ type })))
        .mockResolvedValueOnce(profileAfter.map((type) => ({ type }))),
    },
    $transaction: jest.fn(),
  };
  const queue = { addTrainingLoadRecalcJob: jest.fn() };
  const service = new SuuntoProviderService(
    prisma as unknown as PrismaService,
    { get: () => undefined } as unknown as ConfigService<
      ApiEnvSchemaType,
      true
    >,
    queue as unknown as QueueService,
    {} as ActivityFileParserService,
  );
  const save = (metrics: SuuntoMetricRecord[]) =>
    service['saveMetrics'](9, metrics);
  return { save, prisma, queue, service };
}

const night: SuuntoMetricRecord[] = [
  { type: MetricType.SLEEP_DURATION, date: new Date('2026-11-17'), value: 7 },
  { type: MetricType.HR_REST, date: new Date('2026-11-17'), value: 49 },
];

describe('SuuntoProviderService.saveMetrics', () => {
  it('computes the loads again when the first resting HR joins an HR max', async () => {
    const { save, prisma, queue } = setup(['HR_MAX'], ['HR_MAX', 'HR_REST']);

    await save(night);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(queue.addTrainingLoadRecalcJob).toHaveBeenCalledWith(9);
  });

  it('leaves the loads alone on the following nights', async () => {
    const { save, queue } = setup(['HR_MAX', 'HR_REST'], ['HR_MAX', 'HR_REST']);

    await save(night);

    expect(queue.addTrainingLoadRecalcJob).not.toHaveBeenCalled();
  });

  it('leaves the loads alone while the athlete has no HR max', async () => {
    const { save, queue } = setup([], ['HR_REST']);

    await save(night);

    expect(queue.addTrainingLoadRecalcJob).not.toHaveBeenCalled();
  });
});

describe('SuuntoProviderService.syncMetrics', () => {
  it('saves the rest when one answer is not a list', async () => {
    const { service } = setup([], []);
    const save = jest.fn();
    Object.assign(service, {
      fetchDailyActivityStatistics: async () => [],
      fetchDailyActivitySamples: async () => [],
      fetchSleepData: async () => ({ message: 'busy' }),
      fetchRecoveryData: async () => [],
      saveMetrics: save,
    });

    await service.syncMetrics({
      athleteId: 9,
      importMetricsEnabled: true,
    } as ProviderAccount);

    expect(save).toHaveBeenCalledWith(9, []);
  });

  const sleepEntry = {
    timestamp: '2027-01-01T22:22:00.000+01:00',
    entryData: {
      BedtimeStart: '2027-01-01T22:22:00.000+01:00',
      BedtimeEnd: '2027-01-02T06:22:00.000+01:00',
      Duration: 28800,
    },
  };
  const syncNight = async (fetchDailyActivitySamples: () => unknown) => {
    const { service } = setup([], []);
    const saveNight = jest.fn();
    Object.assign(service, {
      fetchDailyActivityStatistics: async () => [],
      fetchDailyActivitySamples,
      fetchSleepData: async () => [sleepEntry],
      fetchRecoveryData: async () => [],
      saveMetrics: jest.fn(),
      sleepNights: { save: saveNight },
    });
    await service.syncMetrics(
      { athleteId: 9, importMetricsEnabled: true } as ProviderAccount,
      new Date('2026-12-31T04:40:00Z'),
      new Date('2027-01-02T12:00:00Z'),
    );
    return saveNight;
  };

  it('saves the night with its heart rate', async () => {
    const saveNight = await syncNight(async () => [
      { timestamp: '2027-01-02T00:10:00.000+01:00', entryData: { HR: 55 } },
    ]);

    expect(saveNight).toHaveBeenCalledTimes(1);
    expect(saveNight).toHaveBeenCalledWith(
      9,
      'SUUNTO',
      expect.objectContaining({
        day: '2027-01-02',
        heartRate: [[Date.parse('2027-01-01T23:10:00Z') / 1000, 55]],
      }),
    );
  });

  it('keeps the stored curve when the heart rate request fails', async () => {
    const saveNight = await syncNight(async () => {
      throw new Error('timeout');
    });

    expect(saveNight).not.toHaveBeenCalled();
  });
});
