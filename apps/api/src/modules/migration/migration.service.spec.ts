import { MigrationSource, MigrationStatus } from '@openathlete/database';

import { SendEmailEvent } from 'src/events/send-email.event';

import { emptyBundle } from './bundle';
import { MigrationService } from './migration.service';

// An ESM package Jest cannot load, pulled in by the FIT import; unused here
jest.mock('@garmin/fitsdk', () => ({}));
jest.mock('./adapters', () => ({ readMigration: () => emptyBundle() }));

const TEAM = 'team@example.org';

function preview(readable: number, unreadableCount: number) {
  const none = { new: 0, existing: 0 };
  return {
    folders: none,
    templates: none,
    sessions: { new: readable, existing: 0 },
    metrics: none,
    activities: none,
    firstDate: null,
    lastDate: null,
    warnings: [],
    unreadable: [],
    unreadableCount,
  };
}

function setup({
  team = TEAM as string | undefined,
  row = {} as Record<string, unknown>,
  readable = 0,
  unreadableCount = 0,
  job = undefined as unknown,
} = {}) {
  const current = {
    migrationImportId: 7,
    userId: 1,
    athleteId: 10,
    source: MigrationSource.OTHER,
    status: MigrationStatus.PENDING,
    files: [{ name: 'export.zip', key: 'k', size: 1, where: 'local' }],
    bytes: 3 * 1024 * 1024,
    credentials: null,
    assisted: false,
    note: null,
    reviewSince: null,
    ...row,
  };
  const updates: Record<string, unknown>[] = [];
  const prisma = {
    migrationImport: {
      update: jest.fn(async ({ data }) => {
        updates.push(data);
        return current;
      }),
      findUnique: jest.fn(async () => current),
      findMany: jest.fn(async () => [] as unknown[]),
      // The first container to claim a reminder sends it
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    user: {
      findUniqueOrThrow: jest.fn(async () => ({
        userId: 1,
        email: 'coach@example.org',
        firstName: 'Ana',
        language: 'FR',
        timeZone: 'Europe/Paris',
        athlete: { athleteId: 10 },
        coachAthletes: [],
        clubMemberships: [],
      })),
    },
  };
  const emitter = { emit: jest.fn() };
  const queue = { add: jest.fn(), getJob: jest.fn(async () => job) };
  const config = {
    get: (key: string) =>
      ({
        HASH_PEPPER: 'pepper-pepper-pepper-pepper',
        MIGRATION_HELP_NOTIFY_EMAIL: team,
        APP_URL: 'https://app.example.org/',
      })[key],
  };
  const service = new MigrationService(
    prisma as never,
    { read: async () => Buffer.from('x') } as never,
    {
      preview: async () => preview(readable, unreadableCount),
    } as never,
    queue as never,
    config as never,
    emitter as never,
  );
  const emails = () =>
    emitter.emit.mock.calls
      .filter(([slug]) => slug === SendEmailEvent.SLUG)
      .map(([, event]) => (event as SendEmailEvent<never>).payload);
  return { service, updates, emails, prisma, queue };
}

describe('MigrationService review', () => {
  it('tells the team and the user when an export cannot be read', async () => {
    const { service, updates, emails } = setup({ unreadableCount: 4 });
    await service.analyze(7);

    expect(updates[1]).toMatchObject({
      status: MigrationStatus.NEEDS_REVIEW,
      reviewSince: expect.any(Date),
    });
    const [team, user] = emails();
    expect(team).toMatchObject({
      type: 'migration-review-team',
      to: TEAM,
      replyTo: 'coach@example.org',
      params: { reason: 'unreadable', unreadableCount: 4, target: 'self' },
    });
    expect(user).toMatchObject({
      type: 'migration-review',
      to: 'coach@example.org',
      replyTo: TEAM,
      params: {
        stage: 'received',
        url: 'https://app.example.org/dashboard/migration?import=7',
      },
    });
  });

  it('sends an account archive to its uploader, and never calls nothing ready', async () => {
    const { service, updates, emails } = setup({
      row: { athleteId: null, source: MigrationSource.GARMIN },
    });
    await service.analyze(7);

    // A library keeps nothing of a Garmin archive: the uploader's calendar does
    expect(updates).toContainEqual({
      source: MigrationSource.GARMIN,
      athleteId: 10,
    });
    // The (mocked) archive holds nothing: the team looks, not the user
    expect(updates.at(-1)).toMatchObject({
      status: MigrationStatus.NEEDS_REVIEW,
      reviewSince: expect.any(Date),
    });
    expect(emails().map((email) => email.type)).toEqual([
      'migration-review-team',
      'migration-review',
    ]);
  });

  it('holds an import handed to the team, even when it reads', async () => {
    const { service, updates, emails } = setup({
      row: { assisted: true, note: 'All my athletes' },
      readable: 12,
    });
    await service.analyze(7);

    expect(updates[1]).toMatchObject({ status: MigrationStatus.NEEDS_REVIEW });
    expect(emails().map((email) => email.params)).toEqual([
      expect.objectContaining({ reason: 'assisted', note: 'All my athletes' }),
      expect.objectContaining({ stage: 'assisted' }),
    ]);
  });

  it("releases it on a maintainer's rerun, and tells the user", async () => {
    const { service, updates, emails } = setup({
      row: { assisted: true, reviewSince: new Date() },
      readable: 12,
    });
    await service.analyze(7, false, true);

    expect(updates[1]).toMatchObject({
      status: MigrationStatus.READY,
      reviewSince: null,
    });
    expect(emails()).toEqual([
      expect.objectContaining({
        type: 'migration-review',
        params: expect.objectContaining({ stage: 'ready' }),
      }),
    ]);
  });

  it('tells no one twice, and no one without a team', async () => {
    const again = setup({
      row: { reviewSince: new Date() },
      unreadableCount: 2,
    });
    await again.service.analyze(7, false, true);
    expect(again.emails()).toEqual([]);

    const selfHosted = setup({ team: '', unreadableCount: 2 });
    await selfHosted.service.analyze(7);
    expect(selfHosted.emails()).toEqual([]);
  });
});

describe('MigrationService confirm', () => {
  const user = { userId: 1 } as never;
  const job = (state: 'completed' | 'active') => ({
    isCompleted: async () => state === 'completed',
    isFailed: async () => false,
    remove: jest.fn(),
  });

  it('imports again an import analysed again after a first import', async () => {
    const finished = job('completed');
    const { service, queue } = setup({
      row: { status: MigrationStatus.READY },
      job: finished,
    });
    await service.confirm(user, 7);
    // The first import's job keeps the id: left there, the new one is dropped
    expect(finished.remove).toHaveBeenCalled();
    expect(queue.add).toHaveBeenCalledWith(
      'import',
      { kind: 'import', migrationImportId: 7 },
      expect.objectContaining({ jobId: 'migration-import-7' }),
    );
  });

  it('leaves a running job alone', async () => {
    const running = job('active');
    const { service } = setup({
      row: { status: MigrationStatus.READY },
      job: running,
    });
    await service.confirm(user, 7);
    expect(running.remove).not.toHaveBeenCalled();
  });
});

describe('MigrationService reminders', () => {
  it('reminds each user once of imports they never confirmed', async () => {
    const { service, emails, prisma } = setup({ team: '' });
    const ready = { status: MigrationStatus.READY, source: 'STRAVA' };
    prisma.migrationImport.findMany.mockResolvedValueOnce([
      { ...ready, migrationImportId: 21, userId: 1 },
      { ...ready, migrationImportId: 20, userId: 1 },
      { ...ready, migrationImportId: 9, userId: 2 },
    ]);
    prisma.migrationImport.findMany.mockResolvedValueOnce([]);
    prisma.migrationImport.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 1 })
      // Claimed by another container meanwhile
      .mockResolvedValueOnce({ count: 0 });

    expect(await service.remindUnconfirmed()).toBe(1);
    // Every import is marked, so none is reminded again
    expect(prisma.migrationImport.updateMany).toHaveBeenCalledTimes(3);
    // Sent on a self-hosted instance too: no team needed to confirm
    expect(emails()).toEqual([
      expect.objectContaining({
        type: 'migration-review',
        replyTo: undefined,
        params: expect.objectContaining({
          stage: 'waiting',
          source: 'Strava',
          url: 'https://app.example.org/dashboard/migration?import=21',
        }),
      }),
    ]);
  });

  it('leaves alone who imported something since', async () => {
    const { service, emails, prisma } = setup({ team: '' });
    const ready = { status: MigrationStatus.READY, source: 'GARMIN' };
    prisma.migrationImport.findMany
      .mockResolvedValueOnce([
        { ...ready, migrationImportId: 28, userId: 1 },
        { ...ready, migrationImportId: 30, userId: 2 },
      ])
      .mockResolvedValueOnce([
        { userId: 1, migrationImportId: 29 },
        { userId: 2, migrationImportId: 12 },
      ]);
    prisma.migrationImport.updateMany.mockResolvedValue({ count: 1 });

    expect(await service.remindUnconfirmed()).toBe(1);
    // Marked all the same, so it is not looked at every day
    expect(prisma.migrationImport.updateMany).toHaveBeenCalledTimes(2);
    expect(emails()).toEqual([
      expect.objectContaining({
        params: expect.objectContaining({
          url: 'https://app.example.org/dashboard/migration?import=30',
        }),
      }),
    ]);
  });
});
