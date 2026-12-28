import { DelayedError, Job } from 'bullmq';

import { ConnectorProvider, SportType } from '@openathlete/database';

import { CoachActivityNoticeEvent } from '../../../events/coach-activity-notice.event';
import { ActivityInProgressError } from '../../providers-sync/errors/activity-in-progress.error';
import { ProviderRateLimitError } from '../../providers-sync/errors/provider-rate-limit.error';
import { ActivityImportJobData } from '../queue.service';
import { ActivityImportProcessor } from './activity-import.processor';

// The real provider services load ESM-only SDKs; the tests pass fakes
jest.mock('../../providers-sync/providers', () => ({
  GarminProviderService: class {},
  PolarProviderService: class {},
  StravaProviderService: class {},
  SuuntoProviderService: class {},
}));

jest.mock('../../core/services/activity-duplicate.service', () => ({
  ActivityDuplicateService: class {},
}));

jest.mock(
  '../../providers-sync/activity-description/activity-description.service',
  () => ({
    ActivityDescriptionService: class {},
    AFTER_DUPLICATE_DELAY_MS: 180000,
  }),
);

const saved = { eventActivityId: 31, eventId: 30 };

function setup(
  created: boolean,
  {
    known = false,
    copy = null,
    provider = ConnectorProvider.STRAVA,
    excludedSports = [],
  }: {
    known?: boolean;
    copy?: { eventId: number; eventActivityId: number } | null;
    provider?: ConnectorProvider;
    excludedSports?: SportType[];
  } = {},
) {
  const prisma = {
    providerAccount: {
      findUnique: jest.fn().mockResolvedValue({
        providerAccountId: 7,
        athleteId: 70,
        provider,
        status: 'active',
        importActivitiesEnabled: true,
        excludedSports,
      }),
    },
    providerSkippedImport: { upsert: jest.fn() },
    eventActivity: {
      findUnique: jest
        .fn()
        // The same source's copy, looked up by its id first
        .mockResolvedValueOnce(known ? { eventActivityId: 31 } : null)
        .mockResolvedValue({ stream: {} }),
    },
  };
  const duplicates = { findDuplicate: jest.fn().mockResolvedValue(copy) };
  const strava = {
    importActivity: jest.fn().mockResolvedValue({ activity: saved, created }),
  };
  const queue = { addActivityProcessingJob: jest.fn() };
  const emitter = { emit: jest.fn() };
  const descriptions = { schedule: jest.fn().mockResolvedValue(true) };
  const concept2 = {
    importActivity: jest.fn().mockResolvedValue({ activity: saved, created }),
  };
  const processor = new ActivityImportProcessor(
    prisma as never,
    strava as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    queue as never,
    duplicates as never,
    concept2 as never,
    emitter as never,
    undefined,
    descriptions as never,
  );
  return {
    processor,
    prisma,
    emitter,
    queue,
    strava,
    duplicates,
    descriptions,
    concept2,
  };
}

const job = (bulkImport = false) =>
  ({
    data: {
      providerAccountId: 7,
      activity: {
        externalId: 'strava-1',
        sport: SportType.WALK,
        startDate: '2026-01-06T07:00:00.000Z',
        endDate: '2026-01-06T08:00:00.000Z',
        duration: 3600,
      },
      bulkImport,
    },
    updateProgress: jest.fn(),
  }) as unknown as Job<ActivityImportJobData>;

describe('ActivityImportProcessor', () => {
  it('imports queued Concept2 activities through the Concept2 service', async () => {
    const { processor, concept2, queue } = setup(true, {
      provider: ConnectorProvider.CONCEPT2,
    });
    await processor.process(job(true));
    expect(concept2.importActivity).toHaveBeenCalledTimes(1);
    expect(queue.addActivityProcessingJob).toHaveBeenCalledWith(31, 30, true);
  });

  it('announces an activity to coaches when this import saved it', async () => {
    const { processor, emitter, queue } = setup(true);
    await expect(processor.process(job())).resolves.toMatchObject({
      success: true,
      eventId: 30,
    });
    expect(emitter.emit).toHaveBeenCalledWith(
      CoachActivityNoticeEvent.SLUG,
      expect.objectContaining({
        payload: { eventId: 30, kind: 'ACTIVITY', deliveryKey: 'import:30' },
      }),
    );
    expect(queue.addActivityProcessingJob).toHaveBeenCalledWith(31, 30, false);
  });

  it('stays silent for an activity that was already saved', async () => {
    const { processor, emitter, queue } = setup(false);
    await processor.process(job());
    expect(emitter.emit).not.toHaveBeenCalled();
    // It is still processed, as before
    expect(queue.addActivityProcessingJob).toHaveBeenCalled();
  });

  it('stays silent during a history import', async () => {
    const { processor, emitter } = setup(true);
    await processor.process(job(true));
    expect(emitter.emit).not.toHaveBeenCalled();
  });

  it('skips an activity another source already saved', async () => {
    const { processor, strava, queue, emitter, duplicates } = setup(true, {
      copy: { eventId: 12, eventActivityId: 13 },
    });
    await expect(processor.process(job())).resolves.toMatchObject({
      success: true,
      skipped: 'duplicate',
      eventId: 12,
    });
    expect(duplicates.findDuplicate).toHaveBeenCalledWith(70, {
      source: ConnectorProvider.STRAVA,
      startDate: new Date('2026-01-06T07:00:00.000Z'),
      endDate: new Date('2026-01-06T08:00:00.000Z'),
      movingTime: 3600,
    });
    expect(strava.importActivity).not.toHaveBeenCalled();
    expect(queue.addActivityProcessingJob).not.toHaveBeenCalled();
    expect(emitter.emit).not.toHaveBeenCalled();
  });

  it('describes a skipped Strava copy from the activity already saved', async () => {
    const { processor, descriptions } = setup(true, {
      copy: { eventId: 12, eventActivityId: 13 },
    });
    await processor.process(job());
    expect(descriptions.schedule).toHaveBeenCalledWith({
      athleteId: 70,
      stravaActivityId: 'strava-1',
      eventActivityId: 13,
      startDate: new Date('2026-01-06T07:00:00.000Z'),
      delayMs: 180000,
    });
  });

  it('describes no skipped copy from a history import or another provider', async () => {
    const copy = { eventId: 12, eventActivityId: 13 };
    const bulk = setup(true, { copy });
    await bulk.processor.process(job(true));
    expect(bulk.descriptions.schedule).not.toHaveBeenCalled();

    const garmin = setup(true, { copy, provider: ConnectorProvider.GARMIN });
    await garmin.processor.process(job());
    expect(garmin.descriptions.schedule).not.toHaveBeenCalled();
  });

  it('still skips the copy when its description cannot be queued', async () => {
    const { processor, descriptions } = setup(true, {
      copy: { eventId: 12, eventActivityId: 13 },
    });
    descriptions.schedule.mockRejectedValue(new Error('Redis down'));
    await expect(processor.process(job())).resolves.toMatchObject({
      skipped: 'duplicate',
    });
  });

  it('leaves an activity this source saved to its provider', async () => {
    const { processor, strava, duplicates } = setup(false, { known: true });
    await processor.process(job());
    expect(duplicates.findDuplicate).not.toHaveBeenCalled();
    expect(strava.importActivity).toHaveBeenCalled();
  });

  it('leaves out a new activity of an excluded sport, and counts it once', async () => {
    const { processor, prisma, strava, queue, emitter, duplicates } = setup(
      true,
      { excludedSports: [SportType.WALK, SportType.SOCCER] },
    );
    await expect(processor.process(job())).resolves.toEqual({
      success: true,
      skipped: 'sport-filter',
    });
    expect(prisma.providerSkippedImport.upsert).toHaveBeenCalledWith({
      where: {
        providerAccountId_externalId: {
          providerAccountId: 7,
          externalId: 'strava-1',
        },
      },
      create: {
        providerAccountId: 7,
        externalId: 'strava-1',
        sport: SportType.WALK,
      },
      update: { sport: SportType.WALK },
    });
    expect(strava.importActivity).not.toHaveBeenCalled();
    expect(duplicates.findDuplicate).not.toHaveBeenCalled();
    expect(queue.addActivityProcessingJob).not.toHaveBeenCalled();
    expect(emitter.emit).not.toHaveBeenCalled();
  });

  it('imports the sports the filter does not name', async () => {
    const { processor, prisma, strava } = setup(true, {
      excludedSports: [SportType.SOCCER],
    });
    await processor.process(job());
    expect(prisma.providerSkippedImport.upsert).not.toHaveBeenCalled();
    expect(strava.importActivity).toHaveBeenCalled();
  });

  it('keeps updating an activity saved before its sport was excluded', async () => {
    const { processor, prisma, strava } = setup(false, {
      known: true,
      excludedSports: [SportType.WALK],
    });
    await processor.process(job());
    expect(prisma.providerSkippedImport.upsert).not.toHaveBeenCalled();
    expect(strava.importActivity).toHaveBeenCalled();
  });

  it('skips the activities of an account disconnected during its import', async () => {
    const { processor, prisma, strava } = setup(true);
    prisma.providerAccount.findUnique.mockResolvedValue({
      providerAccountId: 7,
      status: 'revoked',
    });
    await expect(processor.process(job(true))).resolves.toMatchObject({
      skipped: 'account-inactive',
    });
    expect(strava.importActivity).not.toHaveBeenCalled();
  });

  it('skips the activities of a deleted account', async () => {
    const { processor, prisma, strava } = setup(true);
    prisma.providerAccount.findUnique.mockResolvedValue(null);
    await expect(processor.process(job(true))).resolves.toMatchObject({
      skipped: 'account-inactive',
    });
    expect(strava.importActivity).not.toHaveBeenCalled();
  });

  it('leaves an activity still being recorded to the next sync', async () => {
    const { processor, strava, emitter, queue } = setup(true);
    strava.importActivity.mockRejectedValue(
      new ActivityInProgressError('COROS', 'coros-1'),
    );
    // Completed, not failed or delayed: the sync then queues it again, with
    // the totals of the finished activity
    await expect(processor.process(job(), 'token')).resolves.toEqual({
      success: true,
      skipped: 'in-progress',
    });
    expect(emitter.emit).not.toHaveBeenCalled();
    expect(queue.addActivityProcessingJob).not.toHaveBeenCalled();
  });

  it('waits for the quota without spending an attempt', async () => {
    const { processor, strava } = setup(true);
    strava.importActivity.mockRejectedValue(
      new ProviderRateLimitError('COROS', 3_600_000),
    );
    const delayed = job();
    const moveToDelayed = jest.fn().mockResolvedValue(undefined);
    Object.assign(delayed, { moveToDelayed });
    await expect(processor.process(delayed, 'token')).rejects.toBeInstanceOf(
      DelayedError,
    );
    expect(moveToDelayed).toHaveBeenCalledWith(expect.any(Number), 'token');
    expect(moveToDelayed.mock.calls[0][0]).toBeGreaterThan(
      Date.now() + 3_500_000,
    );
  });
});
