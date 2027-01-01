import { ProviderAccount } from '@openathlete/database';

import {
  GarminProviderService,
  toImportedGarminActivity,
} from './garmin.provider.service';

// The FIT SDK is ESM, which Jest cannot load
jest.mock('../../core/helpers/activity-file-parser.service', () => ({
  ActivityFileParserService: class {},
}));

const account = { providerAccountId: 1, athleteId: 7 } as ProviderAccount;

/** The cadence stored for a new activity with this Garmin summary */
async function importedCadence(summary: Record<string, unknown>) {
  const create = jest.fn().mockResolvedValue({});
  const tx = {
    event: { create: jest.fn().mockResolvedValue({ eventId: 1 }) },
    eventActivity: { create },
  };
  const prisma = {
    eventActivity: { findFirst: jest.fn().mockResolvedValue(null) },
    $transaction: jest.fn((run: (client: typeof tx) => unknown) => run(tx)),
  };
  const service = new GarminProviderService(
    prisma as never,
    { get: jest.fn() } as never,
    {} as never,
    {} as never,
  );
  const activity = toImportedGarminActivity({
    summaryId: '1',
    activityId: '123',
    activityType: 'RUNNING',
    activityName: 'Run',
    startTimeInSeconds: 1_700_000_000,
    startTimeOffsetInSeconds: 0,
    durationInSeconds: 1200,
    ...summary,
  });
  await service.importActivity(account, activity!);
  return create.mock.calls[0][0].data.averageCadence;
}

describe('Garmin average cadence', () => {
  it('stores the steps of one foot for a run, as FIT files do', async () => {
    expect(
      await importedCadence({ averageRunCadenceInStepsPerMinute: 160 }),
    ).toBe(80);
    expect(
      await importedCadence({ averageRunCadenceInStepsPerMinute: 150.5 }),
    ).toBe(75.3);
  });

  it('keeps bike and swim cadence as Garmin gives them', async () => {
    expect(
      await importedCadence({
        activityType: 'CYCLING',
        averageBikeCadenceInRoundsPerMinute: 88,
      }),
    ).toBe(88);
    expect(
      await importedCadence({
        activityType: 'LAP_SWIMMING',
        averageSwimCadenceInStrokesPerMinute: 28,
      }),
    ).toBe(28);
  });

  it('stores none when Garmin gives none', async () => {
    expect(await importedCadence({})).toBeUndefined();
  });
});
