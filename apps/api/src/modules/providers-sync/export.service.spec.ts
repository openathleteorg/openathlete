import { createHash } from 'crypto';

import type { NormalizedWorkout } from '@openathlete/shared';

import { ProviderExportService } from './export.service';

jest.mock('./adapters', () => ({
  GarminAdapter: class {},
  SuuntoAdapter: class {},
  CorosAdapter: class {},
}));

const normalized = {
  sport: 'RUNNING',
  title: 'Intervals',
  steps: [{ orderIndex: 0 }],
} as unknown as NormalizedWorkout;

function setup(existing: Record<string, unknown> | null) {
  const record = {
    providerWorkoutExportId: 9,
    externalId: '55',
    scheduleId: '77',
  };
  const prisma = {
    athlete: {
      count: jest.fn().mockResolvedValue(0),
      findUnique: jest
        .fn()
        .mockResolvedValue({ user: { userId: 5, language: 'EN' } }),
    },
    trainingZone: {
      findMany: jest.fn().mockResolvedValue([
        {
          trainingZoneId: 11,
          type: 'HEARTRATE',
          index: 1,
          name: 'Threshold',
          values: [{ sports: [] }],
        },
      ]),
    },
    providerWorkoutExport: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(existing),
      upsert: jest.fn().mockResolvedValue(record),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
    },
  };
  const garmin = {
    upsertPlannedWorkout: jest
      .fn()
      .mockResolvedValue({ externalId: '55', scheduleId: '77' }),
    deletePlannedWorkout: jest.fn(),
  };
  const suunto = {
    upsertPlannedWorkout: jest.fn().mockResolvedValue({ externalId: '56' }),
    deletePlannedWorkout: jest.fn(),
  };
  const analytics = { captureForAthlete: jest.fn() };
  const push = { sendPushNotification: jest.fn() };
  const service = new ProviderExportService(
    prisma as never,
    garmin as never,
    suunto as never,
    {} as never,
    analytics as never,
    push as never,
  );
  return { service, prisma, garmin, suunto, analytics, push };
}

const params = {
  athleteId: 1,
  provider: 'garmin' as const,
  workoutId: 3,
  date: '2026-10-28',
  normalized,
};

describe('ProviderExportService.upsertPlannedExport', () => {
  it('reports a workout that reached the device', async () => {
    const { service, analytics } = setup(null);
    await service.upsertPlannedExport(params);

    expect(analytics.captureForAthlete).toHaveBeenCalledWith(
      1,
      'workout_sent_to_device',
      { provider: 'GARMIN', is_update: true },
    );
  });

  it('reports nothing when the device refuses the workout', async () => {
    const { service, garmin, analytics } = setup(null);
    garmin.upsertPlannedWorkout.mockRejectedValue(new Error('refused'));

    await expect(service.upsertPlannedExport(params)).rejects.toThrow();
    expect(analytics.captureForAthlete).not.toHaveBeenCalled();
  });

  it('sends nothing for a workout exported unchanged', async () => {
    const { service, prisma, garmin } = setup(null);
    await service.upsertPlannedExport(params);
    const contentHash =
      prisma.providerWorkoutExport.upsert.mock.calls[0][0].create.contentHash;

    const again = setup({ status: 'success', contentHash, externalId: '55' });
    const result = await again.service.upsertPlannedExport(params);

    expect(garmin.upsertPlannedWorkout).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ skipped: true, externalId: '55' });
    expect(again.garmin.upsertPlannedWorkout).not.toHaveBeenCalled();
    expect(again.prisma.providerWorkoutExport.upsert).not.toHaveBeenCalled();
  });

  it('sends again a workout exported before its provider format changed', async () => {
    const again = setup({
      status: 'success',
      // The hash exports had before the format was part of it
      contentHash: createHash('sha256')
        .update(JSON.stringify({ date: params.date, normalized }))
        .digest('hex'),
      externalId: '55',
    });
    const result = await again.service.upsertPlannedExport({
      ...params,
      provider: 'suunto',
    });

    expect(again.suunto.upsertPlannedWorkout).toHaveBeenCalledTimes(1);
    expect(result.skipped).toBe(false);
  });

  it('keeps the hashes of a provider whose format never changed', async () => {
    // COROS can't delete a workout: resending an unchanged one leaves a copy
    const again = setup({
      status: 'success',
      contentHash: createHash('sha256')
        .update(JSON.stringify({ date: params.date, normalized }))
        .digest('hex'),
      externalId: '55',
    });
    const result = await again.service.upsertPlannedExport(params);

    expect(again.garmin.upsertPlannedWorkout).not.toHaveBeenCalled();
    expect(result).toEqual({ skipped: true, externalId: '55' });
  });

  it('never sends a demo athlete’s sessions', async () => {
    const { service, prisma, garmin } = setup(null);
    prisma.athlete.count.mockResolvedValue(1);

    expect(await service.upsertPlannedExport(params)).toEqual({
      skipped: true,
    });
    expect(prisma.athlete.count).toHaveBeenCalledWith({
      where: { athleteId: 1, user: { demoOwnerId: { not: null } } },
    });
    expect(garmin.upsertPlannedWorkout).not.toHaveBeenCalled();
    expect(prisma.providerWorkoutExport.findMany).not.toHaveBeenCalled();
  });

  it('skips a session without steps, which is no failure', async () => {
    const { service, prisma, garmin } = setup(null);

    const result = await service.upsertPlannedExport({
      ...params,
      normalized: { ...normalized, steps: [] },
    });

    expect(result).toEqual({ skipped: true });
    expect(garmin.upsertPlannedWorkout).not.toHaveBeenCalled();
    expect(prisma.providerWorkoutExport.upsert).not.toHaveBeenCalled();
  });

  it('only treats exports of other days as stale', async () => {
    const { service, prisma, garmin } = setup(null);
    await service.upsertPlannedExport(params);

    expect(prisma.providerWorkoutExport.findMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        NOT: { plannedDate: new Date('2026-10-28T00:00:00.000Z') },
      }),
    });
    expect(garmin.upsertPlannedWorkout).toHaveBeenCalledWith(
      expect.objectContaining({
        previousExternalId: '55',
        previousScheduleId: '77',
      }),
    );
  });

  describe('a step targeting a deleted zone', () => {
    const zoneWorkout = (zoneReference: unknown) =>
      ({
        ...normalized,
        steps: [
          {
            orderIndex: 0,
            stepType: 'ACTIVE',
            durationType: 'TIME',
            durationValue: 600,
            targets: [{ targetType: 'ZONE', targetValue: 99, zoneReference }],
          },
        ],
      }) as unknown as NormalizedWorkout;

    it('tells nothing when the zone of the same name takes over', async () => {
      const { service, garmin, push } = setup(null);
      await service.upsertPlannedExport({
        ...params,
        normalized: zoneWorkout({ type: 'HEARTRATE', name: 'Threshold' }),
      });

      const sent = garmin.upsertPlannedWorkout.mock.calls[0][0].normalized;
      expect(sent.steps[0].targets[0]).toEqual({
        targetType: 'ZONE',
        targetValue: 11,
      });
      expect(push.sendPushNotification).not.toHaveBeenCalled();
    });

    it('tells the athlete the session reached the watch without it', async () => {
      const { service, push } = setup(null);
      await service.upsertPlannedExport({
        ...params,
        normalized: zoneWorkout(null),
      });

      expect(push.sendPushNotification).toHaveBeenCalledWith({
        userId: 5,
        title: 'Session sent without some targets',
        body: '"Intervals" on 2026-10-28 went to Garmin with no target on some steps: their zone was deleted. Pick a zone in the session to send it again.',
        data: { type: 'workout_export_targets_lost' },
      });
    });

    it('tells nothing again while the session is unchanged', async () => {
      const first = setup(null);
      await first.service.upsertPlannedExport({
        ...params,
        normalized: zoneWorkout(null),
      });
      const contentHash =
        first.prisma.providerWorkoutExport.upsert.mock.calls[0][0].create
          .contentHash;

      const again = setup({ status: 'success', contentHash, externalId: '55' });
      await again.service.upsertPlannedExport({
        ...params,
        normalized: zoneWorkout(null),
      });

      expect(again.push.sendPushNotification).not.toHaveBeenCalled();
    });

    it('keeps the hash of a session whose zones all exist', async () => {
      // COROS can't delete a workout: a new hash would leave a copy
      const { service, prisma } = setup(null);
      const reference = { type: 'HEARTRATE', name: 'Threshold' };
      const workout = zoneWorkout(reference);
      workout.steps[0].targets[0].targetValue = 11;
      await service.upsertPlannedExport({ ...params, normalized: workout });

      const { zoneReference: _, ...target } = workout.steps[0].targets[0];
      const before = {
        ...workout,
        steps: [{ ...workout.steps[0], targets: [target] }],
      };
      expect(
        prisma.providerWorkoutExport.upsert.mock.calls[0][0].create.contentHash,
      ).toBe(
        createHash('sha256')
          .update(JSON.stringify({ date: params.date, normalized: before }))
          .digest('hex'),
      );
    });

    it('tells nothing when the device refuses the workout', async () => {
      const { service, garmin, push } = setup(null);
      garmin.upsertPlannedWorkout.mockRejectedValue(new Error('refused'));

      await expect(
        service.upsertPlannedExport({
          ...params,
          normalized: zoneWorkout(null),
        }),
      ).rejects.toThrow();
      expect(push.sendPushNotification).not.toHaveBeenCalled();
    });
  });
});
