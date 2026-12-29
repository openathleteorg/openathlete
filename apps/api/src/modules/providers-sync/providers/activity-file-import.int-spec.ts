import axios from 'axios';

import type { ProviderAccount } from '@openathlete/database';

import { accountFixtureSql } from 'src/modules/auth/services/account-deletion.fixture';
import {
  STREAM_SELECT,
  streamChannels,
} from 'src/modules/core/helpers/stored-stream';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import type { ImportedActivity } from '../base';
import { Concept2ProviderService } from './concept2.provider.service';
import { CorosProviderService } from './coros.provider.service';
import { GarminProviderService } from './garmin.provider.service';
import { PolarProviderService } from './polar.provider.service';
import { SuuntoProviderService } from './suunto.provider.service';

jest.mock('axios', () => {
  const actual = jest.requireActual('axios');
  return {
    __esModule: true,
    ...actual,
    default: {
      ...actual,
      get: jest.fn(),
      post: jest.fn(),
      request: jest.fn(),
    },
  };
});

// ESM only, and the parser is a fake here
jest.mock('@garmin/fitsdk', () => ({}));

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const BYTES = Buffer.from('the original recording');
const PARSED = {
  stream: { time: [0, 1, 2], heartrate: [120, 121, 122] },
  segments: [],
  fit: { sessions: [], laps: [] },
};
const http = axios as unknown as { get: jest.Mock };

const account = (provider: string) =>
  ({
    providerAccountId: 1,
    athleteId: 2001,
    provider,
    status: 'active',
    accessToken: 'access',
    refreshToken: 'refresh',
    expiresAt: new Date(Date.now() + 3_600_000),
    importActivitiesEnabled: true,
  }) as unknown as ProviderAccount;

const activity = (externalId: string, raw: object) =>
  ({
    externalId,
    name: 'Morning run',
    startDate: new Date('2026-12-01T07:00:00Z'),
    endDate: new Date('2026-12-01T08:00:00Z'),
    duration: 3600,
    distance: 10_000,
    sport: 'RUNNING',
    raw,
  }) as unknown as ImportedActivity;

describe('original files of synced activities (PostgreSQL)', () => {
  let prisma: PrismaService;
  const parser = { parseByFileType: jest.fn() };
  const queue = { addActivityProcessingJob: jest.fn() };
  /** The samples in the database when the file is handed over */
  let savedTimes: unknown[];
  const files = { keep: jest.fn() };

  const build = <T>(
    Provider: new (...args: never[]) => T,
    ...optional: unknown[]
  ) =>
    new (Provider as new (...args: unknown[]) => T)(
      prisma,
      { get: () => undefined },
      queue,
      parser,
      ...optional,
      files,
    );

  /** Handed over once, untouched, after the samples were saved */
  const expectKept = async (externalId: string, source: string) => {
    const saved = await prisma.eventActivity.findUniqueOrThrow({
      where: { externalId },
    });
    expect(files.keep.mock.calls).toEqual([
      [
        saved.eventActivityId,
        { bytes: BYTES, format: 'FIT', source, parsed: PARSED },
      ],
    ]);
    expect(savedTimes).toEqual([true]);
    // The import never asks the provider for the file twice
    expect(http.get).toHaveBeenCalledTimes(1);
  };

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
    for (const sql of accountFixtureSql) await prisma.$executeRawUnsafe(sql);
    // Some providers read the account again before each request
    await prisma.providerAccount.updateMany({
      where: { athleteId: 2001 },
      data: {
        externalUserId: 'garmin-user-1',
        refreshToken: 'refresh',
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    savedTimes = [];
    http.get.mockReset().mockResolvedValue({ status: 200, data: BYTES });
    queue.addActivityProcessingJob.mockReset();
    parser.parseByFileType.mockReset().mockResolvedValue(PARSED);
    files.keep.mockReset().mockImplementation(async (eventActivityId) => {
      const row = await prisma.eventActivity.findUniqueOrThrow({
        where: { eventActivityId },
        select: STREAM_SELECT,
      });
      savedTimes.push(streamChannels(row).includes('time'));
    });
  });

  it('keeps the file of a Suunto workout', async () => {
    await build(SuuntoProviderService).importActivity(
      account('SUUNTO'),
      activity('suunto-1', {
        workoutKey: 'suunto-1',
        activityId: 1,
        totalDistance: 10_000,
        totalTime: 3600,
      }),
    );
    await expectKept('suunto-1', 'SUUNTO');
  });

  it('keeps the file of a Polar exercise', async () => {
    await build(PolarProviderService).importActivity(
      account('POLAR'),
      activity('polar-1', { id: 'polar-1', sport: 'RUNNING' }),
    );
    await expectKept('polar-1', 'POLAR');
  });

  it('keeps the file of a COROS activity', async () => {
    const coros = build(CorosProviderService);
    jest.spyOn(coros, 'callTool').mockResolvedValue('https://files.test/1.fit');
    await coros.importActivity(
      account('COROS'),
      activity('coros-1', { labelId: '1', sportType: 100 }),
    );
    await expectKept('coros-1', 'COROS');
  });

  it('keeps the file of a Concept2 result', async () => {
    await build(Concept2ProviderService).importActivity(
      account('CONCEPT2'),
      activity('concept2-1', {
        id: 1,
        date: '2026-12-01 08:00:00',
        type: 'rower',
        distance: 10_000,
        time: 36_000,
      }),
    );
    await expectKept('concept2-1', 'CONCEPT2');
  });

  it('keeps the file Garmin announces for a saved activity', async () => {
    await prisma.event.create({
      data: {
        athleteId: 2001,
        type: 'ACTIVITY',
        name: 'Morning run',
        startDate: new Date('2026-12-01T07:00:00Z'),
        endDate: new Date('2026-12-01T08:00:00Z'),
        activity: {
          create: {
            provider: 'GARMIN',
            externalId: '123456',
            sport: 'RUNNING',
            distance: 10_000,
            movingTime: 3600,
            averageSpeed: 2.7,
            maxSpeed: 4,
            elevationGain: 0,
          },
        },
      },
    });

    await build(GarminProviderService, undefined).processNotification(
      {
        summaryType: 'activityFiles',
        userId: 'garmin-user-1',
        callbackURL:
          'https://apis.garmin.com/wellness-api/rest/activityFile?id=1&token=t',
        entry: { fileType: 'FIT', activityId: 123456 },
      },
      { lastAttempt: false },
    );
    await expectKept('123456', 'GARMIN');
  });
});
