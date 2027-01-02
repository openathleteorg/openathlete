import { NoSuchKey } from '@aws-sdk/client-s3';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';

import type { ConfigService } from '@nestjs/config';

import type { ApiEnvSchemaType } from '@openathlete/shared';

import type { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { accountFixtureSql } from 'src/modules/auth/services/account-deletion.fixture';
import { CaslAbilityFactory } from 'src/modules/auth/services/casl-ability.factory';
import { EventService } from 'src/modules/core/services/event.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  ACTIVITY_FILE_KEY_PREFIX,
  ActivityFileService,
} from './activity-file.service';
import type { StorageService } from './storage.service';

// ESM only, and not used here
jest.mock('@garmin/fitsdk', () => ({}));

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

// An activity of the fixture
const ACTIVITY = 3501;
const EVENT = 3002;
const FIT = Buffer.from('a FIT file, as the watch wrote it');
const file = { bytes: FIT, format: 'FIT', source: 'SUUNTO' } as const;

describe('ActivityFileService (PostgreSQL)', () => {
  let prisma: PrismaService;
  const objects = new Map<string, Buffer>();
  const storage = {
    isEnabled: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
    list: jest.fn(),
    get: jest.fn(),
  };
  const serviceWith = (keep: boolean) =>
    new ActivityFileService(
      prisma,
      storage as unknown as StorageService,
      { get: () => keep } as unknown as ConfigService<ApiEnvSchemaType, true>,
    );

  const eventsWith = (files: ActivityFileService) =>
    new EventService(
      prisma,
      new CaslAbilityFactory(),
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      undefined,
      files,
    );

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
    // Its file is what these tests write
    await prisma.activityFile.deleteMany();
    objects.clear();
    storage.isEnabled.mockReset().mockReturnValue(true);
    storage.put.mockReset().mockImplementation(async (key, body) => {
      objects.set(key, body);
    });
    storage.delete.mockReset().mockImplementation(async (keys: string[]) => {
      for (const key of keys) objects.delete(key);
    });
  });

  it('keeps the bytes in the bucket and what describes them in the database', async () => {
    await serviceWith(true).keep(ACTIVITY, file);

    const row = await prisma.activityFile.findUniqueOrThrow({
      where: { eventActivityId: ACTIVITY },
    });
    expect(row).toMatchObject({
      format: 'FIT',
      size: FIT.length,
      sha256: createHash('sha256').update(FIT).digest('hex'),
      source: 'SUUNTO',
    });
    expect(row.key.startsWith(ACTIVITY_FILE_KEY_PREFIX)).toBe(true);
    expect(objects.get(row.key)).toEqual(FIT);
  });

  it('keeps nothing until the instance turns it on, bucket or not', async () => {
    await serviceWith(false).keep(ACTIVITY, file);
    storage.isEnabled.mockReturnValue(false);
    await serviceWith(true).keep(ACTIVITY, file);

    expect(storage.put).not.toHaveBeenCalled();
    expect(await prisma.activityFile.count()).toBe(0);
  });

  it('lets the import go on when the bucket fails', async () => {
    storage.put.mockRejectedValue(new Error('bucket down'));

    await expect(
      serviceWith(true).keep(ACTIVITY, file),
    ).resolves.toBeUndefined();
    expect(await prisma.activityFile.count()).toBe(0);
  });

  it('takes the object back when its activity was deleted during the upload', async () => {
    storage.put.mockImplementation(async (key, body) => {
      objects.set(key, body);
      await prisma.$executeRaw`TRUNCATE event_activity CASCADE`;
    });

    await serviceWith(true).keep(ACTIVITY, file);

    expect(storage.put).toHaveBeenCalledTimes(1);
    expect(objects.size).toBe(0);
  });

  it('does not throw when taking the object back fails too', async () => {
    storage.delete.mockRejectedValue(new Error('bucket down'));

    await expect(
      serviceWith(true).keep(999_999, file),
    ).resolves.toBeUndefined();
    expect(storage.delete).toHaveBeenCalledTimes(1);
  });

  it('waits for a file that can be read', async () => {
    const service = serviceWith(true);
    const truncated = { ...file, bytes: Buffer.from('a FIT') };
    // What the parser answers for a truncated file: no error
    const unread = { stream: {}, segments: [] };
    await service.keep(ACTIVITY, { ...truncated, parsed: unread });
    expect(storage.put).not.toHaveBeenCalled();

    // A strength session: no samples, but a FIT all the same
    const fit = { fileType: 4, sessions: [{}], decodeErrors: false };
    await service.keep(ACTIVITY, { ...file, parsed: { ...unread, fit } });
    expect([...objects.values()]).toEqual([FIT]);
  });

  it('keeps the first file of an activity', async () => {
    const service = serviceWith(true);
    await service.keep(ACTIVITY, file);
    await service.keep(ACTIVITY, { ...file, bytes: Buffer.from('another') });

    expect([...objects.values()]).toEqual([FIT]);
    expect(await prisma.activityFile.count()).toBe(1);
  });

  describe('for whoever may read the activity', () => {
    const user = (athleteId: number) =>
      ({
        userId: athleteId,
        email: 'reader@example.test',
        athlete: { athleteId },
        coachAthletes: [],
      }) as unknown as AuthUser;
    // The fixture's athlete owns the event 3002, not the coach
    const [OWNER, OTHER] = [user(2001), user(2002)];
    const events = () => eventsWith(serviceWith(false));

    beforeEach(async () => {
      storage.get
        .mockReset()
        .mockImplementation(async (key: string) =>
          Readable.from([objects.get(key)]),
        );
      await serviceWith(true).keep(ACTIVITY, file);
    });

    it('gives the file back byte for byte, and says there is one', async () => {
      expect(await events().getEventById(OWNER, EVENT)).toMatchObject({
        originalFileFormat: 'FIT',
      });

      const original = await events().getEventOriginalFile(OWNER, EVENT);
      expect(await buffer(original.body)).toEqual(FIT);
      expect(original.size).toBe(FIT.length);
      expect(original.fileName).toMatch(/^2026-01-06-.*-original\.fit$/);
    });

    it('refuses anyone else, without reading the bucket', async () => {
      await expect(events().getEventOriginalFile(OTHER, EVENT)).rejects.toThrow(
        'Event not found',
      );
      expect(storage.get).not.toHaveBeenCalled();
    });

    it('answers 404 when the bucket lost the object', async () => {
      storage.get.mockRejectedValue(
        new NoSuchKey({ message: 'gone', $metadata: {} }),
      );
      await expect(events().getEventOriginalFile(OWNER, EVENT)).rejects.toThrow(
        'No original file',
      );
    });

    it('offers nothing without a file or without a bucket', async () => {
      storage.isEnabled.mockReturnValue(false);
      expect(await events().getEventById(OWNER, EVENT)).not.toHaveProperty(
        'originalFileFormat',
      );
      storage.isEnabled.mockReturnValue(true);
      await prisma.activityFile.deleteMany();
      await expect(events().getEventOriginalFile(OWNER, EVENT)).rejects.toThrow(
        'No original file',
      );
    });
  });

  describe('when its activity is deleted', () => {
    // Turned off since: the files kept before are still deleted
    const removeEvent = () => eventsWith(serviceWith(false)).removeEvent(EVENT);
    const eventLeft = () =>
      prisma.event.findUnique({
        where: { eventId: EVENT },
        select: { activity: { select: { file: { select: { key: true } } } } },
      });

    beforeEach(() => serviceWith(true).keep(ACTIVITY, file));

    it('deletes the object, then the rows', async () => {
      storage.delete.mockImplementation(async (keys: string[]) => {
        expect(await prisma.activityFile.count()).toBe(1);
        for (const key of keys) objects.delete(key);
      });

      await removeEvent();

      expect(objects.size).toBe(0);
      expect(await eventLeft()).toBeNull();
      expect(await prisma.activityFile.count()).toBe(0);
    });

    it('keeps the activity whole when the bucket fails', async () => {
      storage.delete.mockRejectedValue(new Error('bucket down'));
      const before = await prisma.activityFeedbackQuestion.count();
      expect(before).toBeGreaterThan(0);

      await expect(removeEvent()).rejects.toThrow('bucket down');

      expect((await eventLeft())?.activity?.file).not.toBeNull();
      expect(await prisma.activityFeedbackQuestion.count()).toBe(before);
    });

    it('deletes every row or none', async () => {
      // The last delete fails: the ones before it are undone
      await prisma.$executeRawUnsafe(
        `CREATE FUNCTION refuse() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'refused'; END $$ LANGUAGE plpgsql`,
      );
      await prisma.$executeRawUnsafe(
        `CREATE TRIGGER refuse BEFORE DELETE ON event FOR EACH ROW EXECUTE FUNCTION refuse()`,
      );
      try {
        await expect(removeEvent()).rejects.toThrow('refused');
      } finally {
        await prisma.$executeRawUnsafe(`DROP FUNCTION refuse() CASCADE`);
      }

      expect((await eventLeft())?.activity).not.toBeNull();
      expect(await prisma.activityFeedbackQuestion.count()).toBeGreaterThan(0);
    });

    it('deletes the rows of an instance that no longer has a bucket', async () => {
      storage.isEnabled.mockReturnValue(false);
      await removeEvent();
      expect(storage.delete).not.toHaveBeenCalled();
      expect(await eventLeft()).toBeNull();
    });
  });

  describe('when the instance limits how long files are kept', () => {
    const serviceKeeping = (days: number | undefined) =>
      new ActivityFileService(
        prisma,
        storage as unknown as StorageService,
        {
          get: (name: string) =>
            name === 'ACTIVITY_FILE_RETENTION_DAYS' ? days : false,
        } as unknown as ConfigService<ApiEnvSchemaType, true>,
      );
    const now = new Date('2027-03-31T03:45:00Z');
    const storedOn = (createdAt: string) =>
      prisma.activityFile.updateMany({ data: { createdAt } });

    beforeEach(() => serviceWith(true).keep(ACTIVITY, file));

    it('deletes the object and the row once the time has passed, not the activity', async () => {
      await storedOn('2027-03-01T03:45:01Z');
      expect(await serviceKeeping(30).deleteExpired(now)).toBe(0);
      expect(objects.size).toBe(1);

      await storedOn('2027-03-01T03:44:59Z');
      expect(await serviceKeeping(30).deleteExpired(now)).toBe(1);
      expect(objects.size).toBe(0);
      expect(await prisma.activityFile.count()).toBe(0);
      expect(
        await prisma.eventActivity.count({
          where: { eventActivityId: ACTIVITY },
        }),
      ).toBe(1);
    });

    it('keeps the row for the next night when the bucket fails', async () => {
      await storedOn('2026-01-01T00:00:00Z');
      storage.delete.mockRejectedValueOnce(new Error('bucket down'));

      await expect(serviceKeeping(30).deleteExpired(now)).rejects.toThrow(
        'bucket down',
      );
      expect(await prisma.activityFile.count()).toBe(1);
      expect(await serviceKeeping(30).deleteExpired(now)).toBe(1);
    });

    it('keeps everything without a limit, or without a bucket', async () => {
      await storedOn('2020-01-01T00:00:00Z');

      expect(await serviceKeeping(undefined).deleteExpired(now)).toBe(0);
      storage.isEnabled.mockReturnValue(false);
      expect(await serviceKeeping(30).deleteExpired(now)).toBe(0);
      expect(await prisma.activityFile.count()).toBe(1);
    });
  });

  it('sweeps the objects no row knows, once they are a day old', async () => {
    await serviceWith(true).keep(ACTIVITY, file);
    const [kept] = objects.keys();
    const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
    storage.list.mockImplementation(async function* () {
      yield { key: kept, lastModified: old };
      yield { key: 'activity-files/orphan', lastModified: old };
      yield { key: 'activity-files/uploading', lastModified: new Date() };
    });

    expect(await serviceWith(false).deleteOrphans()).toBe(1);
    expect(storage.list).toHaveBeenCalledWith(ACTIVITY_FILE_KEY_PREFIX);
    expect(storage.delete.mock.calls).toEqual([[['activity-files/orphan']]]);
  });
});
