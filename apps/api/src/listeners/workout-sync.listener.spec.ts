import { SPORT_TYPE } from '@openathlete/shared';

import { WorkoutPlannedChangedEvent } from 'src/events';

import { WorkoutSyncListener } from './workout-sync.listener';

// An ESM package Jest cannot load, pulled in through the export service
jest.mock('@garmin/fitsdk', () => ({}));

function setup(storedSport: SPORT_TYPE, timeZone: string | null = null) {
  const prisma = {
    providerAccount: {
      findMany: jest.fn().mockResolvedValue([{ provider: 'GARMIN' }]),
    },
    workout: {
      findUnique: jest
        .fn()
        .mockResolvedValue({ workoutId: 7, eventTrainingId: 3, steps: [] }),
    },
    event: {
      findUnique: jest.fn().mockResolvedValue({
        name: 'Endurance ride',
        training: { sport: storedSport, description: null },
        athlete: { user: { timeZone, userId: 5, language: 'FR' } },
      }),
    },
  };
  const exportService = {
    upsertPlannedExport: jest
      .fn()
      .mockResolvedValue({ skipped: false, lostSteps: 0 }),
    deleteExportsForWorkout: jest.fn().mockResolvedValue(undefined),
  };
  const push = { sendPushNotification: jest.fn() };
  const listener = new WorkoutSyncListener(
    prisma as never,
    exportService as never,
    push as never,
  );
  return { listener, exportService, prisma, push };
}

describe('WorkoutSyncListener', () => {
  it('exports the sport saved on the session, not the one in the event', async () => {
    const { listener, exportService } = setup(SPORT_TYPE.CYCLING);

    await listener.handle(
      new WorkoutPlannedChangedEvent({
        eventId: 1,
        athleteId: 9,
        workoutId: 7,
        startDate: new Date(Date.now() + 86400_000),
        sport: SPORT_TYPE.RUNNING,
      }),
    );

    expect(exportService.upsertPlannedExport).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'garmin',
        normalized: expect.objectContaining({ sport: SPORT_TYPE.CYCLING }),
      }),
    );
  });

  it("schedules the session on the athlete's local day, not the UTC one", async () => {
    const { listener, exportService } = setup(
      SPORT_TYPE.RUNNING,
      'Australia/Perth',
    );
    // 22:00 UTC tomorrow is 06:00 the day after in Perth (UTC+8)
    const startDate = new Date(Date.now() + 86400_000);
    startDate.setUTCHours(22, 0, 0, 0);
    const perthDay = new Date(startDate.getTime() + 8 * 3600_000)
      .toISOString()
      .slice(0, 10);

    await listener.handle(
      new WorkoutPlannedChangedEvent({
        eventId: 1,
        athleteId: 9,
        workoutId: 7,
        startDate,
        sport: SPORT_TYPE.RUNNING,
      }),
    );

    expect(exportService.upsertPlannedExport).toHaveBeenCalledWith(
      expect.objectContaining({ date: perthDay }),
    );
  });

  it('sends one localized notice for both watches and none on a skipped retry', async () => {
    const { listener, exportService, prisma, push } = setup(
      SPORT_TYPE.RUNNING,
      'Australia/Perth',
    );
    prisma.providerAccount.findMany.mockResolvedValue([
      { provider: 'GARMIN' },
      { provider: 'COROS' },
    ]);
    const startDate = new Date(Date.now() + 86400_000);
    startDate.setUTCHours(22, 0, 0, 0);
    const event = new WorkoutPlannedChangedEvent({
      eventId: 1,
      athleteId: 9,
      workoutId: 7,
      startDate,
      sport: SPORT_TYPE.RUNNING,
    });
    exportService.upsertPlannedExport.mockResolvedValue({
      skipped: false,
      lostSteps: 2,
    });
    await listener.handle(event);
    const day = startDate.toLocaleDateString('fr-FR', {
      timeZone: 'Australia/Perth',
      day: 'numeric',
      month: 'long',
    });
    expect(push.sendPushNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 5,
        body: expect.stringContaining(`du ${day} est sur Garmin, COROS`),
        data: { type: 'workout_export_targets_lost', eventId: '1' },
      }),
    );
    exportService.upsertPlannedExport.mockResolvedValue({ skipped: true });
    await listener.handle(event);
    expect(push.sendPushNotification).toHaveBeenCalledTimes(1);
  });
});
