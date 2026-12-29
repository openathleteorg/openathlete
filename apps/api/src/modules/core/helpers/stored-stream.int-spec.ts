import { Prisma } from '@openathlete/database';

import { accountFixtureSql } from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { compressActivityStream } from './activity-stream';
import {
  HAS_STREAM,
  STREAM_SELECT,
  hasChannelSql,
  readStream,
  replaceStream,
  setStreamObjectReader,
  streamChannels,
} from './stored-stream';
import { packStream } from './stream-codec';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

// The fixture's activity 3501
const eventActivityId = 3501;
const recording = { time: [0, 1, 2], watts: [200, 210, 220] };

describe('stored stream (PostgreSQL)', () => {
  let prisma: PrismaService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
  });

  afterAll(async () => {
    setStreamObjectReader(undefined);
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    setStreamObjectReader(undefined);
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
    for (const sql of accountFixtureSql) await prisma.$executeRawUnsafe(sql);
  });

  const setColumn = (stream: object | null) =>
    prisma.eventActivity.update({
      where: { eventActivityId },
      data: { stream: stream ?? Prisma.DbNull },
    });
  const setRow = async (inBucket = false) => {
    const packed = await packStream(recording);
    await prisma.storedStream.create({
      data: {
        ...packed,
        eventActivityId,
        ...(inBucket && { data: null, objectKey: 'streams/v1/test' }),
      },
    });
    return packed;
  };
  const row = () =>
    prisma.eventActivity.findUniqueOrThrow({
      where: { eventActivityId },
      select: STREAM_SELECT,
    });
  /** The activity as each filter sees it: Prisma's, then the SQL one */
  const seen = async (channel: string) => {
    const [{ has }] = await prisma.$queryRaw<{ has: boolean }[]>`
      SELECT ${hasChannelSql('a', channel)} AS has
      FROM event_activity a WHERE event_activity_id = ${eventActivityId}`;
    const listed = await prisma.eventActivity.count({
      where: { eventActivityId, ...HAS_STREAM },
    });
    return [listed === 1, has];
  };

  it('finds no recording where there is none', async () => {
    await setColumn(null);
    expect(await readStream(await row())).toBeNull();
    expect(streamChannels(await row())).toEqual([]);
    expect(await seen('watts')).toEqual([false, false]);
  });

  it('reads the former column', async () => {
    await setColumn({ time: [{ s: 0, i: 4 }], watts: [{ r: 4, v: 200 }] });
    expect(await readStream(await row())).toEqual({
      time: [0, 1, 2, 3],
      watts: [200, 200, 200, 200],
    });
    expect(await seen('watts')).toEqual([true, true]);
    expect(await seen('latlng')).toEqual([true, false]);
  });

  it('reads the packed row', async () => {
    await setColumn(null);
    await setRow();
    expect(await readStream(await row())).toEqual(recording);
    expect(streamChannels(await row())).toEqual(['time', 'watts']);
    expect(await seen('watts')).toEqual([true, true]);
    expect(await seen('latlng')).toEqual([true, false]);
  });

  it('prefers the column, written later by the previous release', async () => {
    await setRow();
    await setColumn({ heartrate: [120] });
    expect(await readStream(await row())).toEqual({ heartrate: [120] });
    expect(streamChannels(await row())).toEqual(['heartrate']);
    expect(await seen('watts')).toEqual([true, false]);
  });

  it('reads the bucket, and refuses what it cannot trust', async () => {
    await setColumn(null);
    const { data } = await setRow(true);
    await expect(readStream(await row())).rejects.toThrow('no access');
    setStreamObjectReader(async () => data);
    expect(await readStream(await row())).toEqual(recording);
    expect(await seen('watts')).toEqual([true, true]);
    setStreamObjectReader(async () => data.subarray(1));
    await expect(readStream(await row())).rejects.toThrow('damaged');
  });

  it('replaces a recording wherever it was, for the packed row', async () => {
    const next = { time: [0, 1], heartrate: [130, 131] };
    const replace = async () =>
      prisma.eventActivity.update({
        where: { eventActivityId },
        data: await replaceStream(compressActivityStream(next)),
      });
    // From the column
    await setColumn({ watts: [1] });
    await replace();
    expect((await row()).stream).toBeNull();
    expect(await readStream(await row())).toEqual(next);
    // From the bucket: the key goes, so the old object is not read again
    await prisma.storedStream.delete({ where: { eventActivityId } });
    await setRow(true);
    await replace();
    expect((await row()).storedStream).toMatchObject({ objectKey: null });
    expect(await readStream(await row())).toEqual(next);
  });

  it('keeps one whole recording when two imports write at once', async () => {
    await setColumn({ watts: [1] });
    const recordings = Array.from({ length: 6 }, (_, i) => ({
      time: [0, 1, 2],
      heartrate: [100 + i, 100 + i, 100 + i],
    }));
    const results = await Promise.allSettled(
      recordings.map(async (recording) =>
        prisma.eventActivity.update({
          where: { eventActivityId },
          data: await replaceStream(compressActivityStream(recording)),
        }),
      ),
    );
    expect(results.filter((r) => r.status === 'rejected')).toEqual([]);
    expect(recordings).toContainEqual(await readStream(await row()));
    expect((await row()).stream).toBeNull();
  });

  it('refuses a row in neither place, and goes with its activity', async () => {
    await setColumn(null);
    await setRow();
    await expect(
      prisma.storedStream.update({
        where: { eventActivityId },
        data: { data: null },
      }),
    ).rejects.toThrow('activity_stream_one_place');
    const [{ definition }] = await prisma.$queryRaw<{ definition: string }[]>`
      SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
      WHERE conname = 'activity_stream_event_activity_id_fkey'`;
    expect(definition).toContain('ON DELETE CASCADE');
  });
});
