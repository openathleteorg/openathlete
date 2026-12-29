import type { ConfigService } from '@nestjs/config';

import type { ApiEnvSchemaType } from '@openathlete/shared';

import {
  DELETED_USER_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { AccountDeletionService } from 'src/modules/auth/services/account-deletion.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { compressActivityStream } from '../core/helpers/activity-stream';
import {
  STREAM_SELECT,
  readStream,
  replaceStream,
} from '../core/helpers/stored-stream';
import { FakeS3 } from './stream-buckets.fixture';
import { StreamBucketsService } from './stream-buckets.service';
import { StreamMoverService } from './stream-mover.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

// The fixture's activity 3501, on event 3002
const eventActivityId = 3501;
const recording = { time: [0, 1, 2], heartrate: [120, 121, 122] };
const newer = { time: [0, 1, 2], heartrate: [150, 151, 152] };

describe('moving recordings (PostgreSQL)', () => {
  let prisma: PrismaService;
  let mover: StreamMoverService;
  let buckets: StreamBucketsService;
  const main = new FakeS3();
  const copy = new FakeS3();

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    await Promise.all([main.start(), copy.start()]);
    buckets = new StreamBucketsService({
      get: (name: string) =>
        ({ ...main.env('STREAMS_S3'), ...copy.env('STREAMS_COPY_S3') })[name],
    } as unknown as ConfigService<ApiEnvSchemaType, true>);
    buckets.onModuleInit();
    mover = new StreamMoverService(prisma, buckets);
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await Promise.all([main.stop(), copy.stop()]);
  });

  beforeEach(async () => {
    main.reset();
    copy.reset();
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
    for (const sql of accountFixtureSql) await prisma.$executeRawUnsafe(sql);
    // Only the activity under test has a recording
    await prisma.$executeRaw`UPDATE event_activity SET stream = NULL`;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const setAge = (days: number) =>
    prisma.$executeRaw`
      UPDATE event SET start_date = now() - make_interval(days => ${days}::int)
      WHERE event_id = (SELECT event_id FROM event_activity WHERE event_activity_id = ${eventActivityId})`;
  const setColumn = async (days: number) => {
    await setAge(days);
    await prisma.eventActivity.update({
      where: { eventActivityId },
      data: { stream: compressActivityStream(recording) as object },
    });
  };
  const write = async (stream: typeof recording) =>
    prisma.eventActivity.update({
      where: { eventActivityId },
      data: await replaceStream(compressActivityStream(stream)),
    });
  /** Written long enough ago to be moved */
  const settle = () =>
    prisma.$executeRaw`UPDATE activity_stream SET written_at = now() - interval '3 days'`;
  const read = async () =>
    readStream(
      await prisma.eventActivity.findUniqueOrThrow({
        where: { eventActivityId },
        select: STREAM_SELECT,
      }),
    );
  const garbage = () => prisma.streamObjectGarbage.findMany();
  const moved = { moved: 1, changed: 0, failed: 0 };

  it('empties the column to both buckets for an old activity', async () => {
    await setColumn(200);
    expect(await mover.emptyColumn()).toEqual(moved);
    expect(await mover.count()).toEqual({ column: 0, table: 0, bucket: 1 });
    expect([main.objects.size, copy.objects.size]).toEqual([1, 1]);
    expect(await garbage()).toEqual([]);
    expect(await read()).toEqual(recording);
  });

  it('empties the column to the packed table for a recent one', async () => {
    await setColumn(5);
    expect(await mover.emptyColumn()).toEqual(moved);
    expect(await mover.count()).toEqual({ column: 0, table: 1, bucket: 0 });
    expect(main.objects.size).toBe(0);
    expect(await read()).toEqual(recording);
  });

  it('offloads only old activities whose recording has settled', async () => {
    const nothing = { moved: 0, changed: 0, failed: 0 };
    await write(recording);
    await setAge(200);
    expect(await mover.offload()).toEqual(nothing);
    await settle();
    await setAge(5);
    expect(await mover.offload()).toEqual(nothing);
    await setAge(200);
    expect(await mover.offload()).toEqual(moved);
    expect(await read()).toEqual(recording);
  });

  it.each(['column', 'table'] as const)(
    'lets a recording written during the upload win (%s)',
    async (from) => {
      if (from === 'column') await setColumn(200);
      else {
        await write(recording);
        await setAge(200);
        await settle();
      }
      const upload = buckets.write.bind(buckets);
      jest.spyOn(buckets, 'write').mockImplementation(async (...args) => {
        await upload(...args);
        await write(newer);
      });
      const result =
        from === 'column' ? await mover.emptyColumn() : await mover.offload();
      expect(result).toEqual({ moved: 0, changed: 1, failed: 0 });
      expect(await read()).toEqual(newer);
      // The object sent for nothing goes a day later
      expect(await garbage()).toHaveLength(1);
    },
  );

  it('erases nothing when a bucket refuses or alters the object', async () => {
    await setColumn(200);
    copy.failing = true;
    expect(await mover.emptyColumn()).toMatchObject({ moved: 0, failed: 1 });
    copy.failing = false;
    copy.altering = true;
    expect(await mover.emptyColumn()).toMatchObject({ moved: 0, failed: 1 });
    expect(await mover.count()).toEqual({ column: 1, table: 0, bucket: 0 });
    expect(await read()).toEqual(recording);
  });

  it('reads the copy when the main bucket fails or lost the object', async () => {
    await setColumn(200);
    await mover.emptyColumn();
    main.failing = true;
    expect(await read()).toEqual(recording);
    main.failing = false;
    main.objects.clear();
    expect(await read()).toEqual(recording);
    expect(await mover.check(10)).toEqual({
      read: 1,
      faults: [expect.stringContaining('streams/v1/3501/')],
    });
    copy.objects.clear();
    await expect(read()).rejects.toThrow();
  });

  it('brings a recording back, and keeps its object for the backups', async () => {
    await setColumn(200);
    await mover.emptyColumn();
    expect(await mover.bringBack()).toEqual(moved);
    expect(await mover.count()).toEqual({ column: 0, table: 1, bucket: 0 });
    expect(await read()).toEqual(recording);
    const [{ deleteAfter }] = await garbage();
    expect(deleteAfter.getTime() - Date.now()).toBeGreaterThan(34 * 86400_000);
    expect(await mover.collectGarbage()).toBe(0);
    expect(main.objects.size).toBe(1);
    await prisma.streamObjectGarbage.updateMany({
      data: { deleteAfter: new Date(0) },
    });
    expect(await mover.collectGarbage()).toBe(1);
    expect([main.objects.size, copy.objects.size]).toEqual([0, 0]);
  });

  it('keeps the note of an object a bucket failed to delete', async () => {
    await setColumn(200);
    await mover.emptyColumn();
    await prisma.storedStream.delete({ where: { eventActivityId } });
    await prisma.streamObjectGarbage.updateMany({
      data: { deleteAfter: new Date(0) },
    });
    copy.failing = true;
    await expect(mover.collectGarbage()).rejects.toThrow();
    expect(await garbage()).toHaveLength(1);
    copy.failing = false;
    expect(await mover.collectGarbage()).toBe(1);
  });

  it('erases the objects of a deleted account at once', async () => {
    await setColumn(200);
    await mover.emptyColumn();
    await new AccountDeletionService(prisma, {
      cancelSubscriptionNow: jest.fn(),
    } as never).deleteAccount(DELETED_USER_ID);
    expect(await mover.collectGarbage()).toBe(1);
    expect([main.objects.size, copy.objects.size]).toEqual([0, 0]);
  });
});
