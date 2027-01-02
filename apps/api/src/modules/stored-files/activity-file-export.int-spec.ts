import { NoSuchKey } from '@aws-sdk/client-s3';
import AdmZip from 'adm-zip';
import { randomBytes } from 'node:crypto';
import { PassThrough, Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

import {
  COACH_USER_ID,
  DELETED_USER_ID as USER_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { ActivityFileExportService } from './activity-file-export.service';
import type { StorageService } from './storage.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const ATHLETE = 2001;
const ride = (i: number) => Buffer.from(`ride ${i} `.repeat(20_000));

describe('ActivityFileExportService (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: ActivityFileExportService;
  const storage = { isEnabled: jest.fn(), get: jest.fn() };

  /** Same day, same name: only the id tells these activities apart */
  const addRides = async (count: number) => {
    const ids: number[] = [];
    for (let i = 0; i < count; i++) {
      const event = await prisma.event.create({
        data: {
          name: 'Morning ride',
          type: 'ACTIVITY',
          startDate: new Date(Date.UTC(2026, 4, 1, 6, i)),
          endDate: new Date(Date.UTC(2026, 4, 1, 7, i)),
          athleteId: ATHLETE,
          activity: {
            create: {
              distance: 1,
              elevationGain: 0,
              movingTime: 1,
              averageSpeed: 1,
              maxSpeed: 1,
              externalId: `export-${i}`,
              sport: 'CYCLING',
              file: {
                create: {
                  key: `activity-files/${i}`,
                  format: i === 0 ? 'GPX' : 'FIT',
                  size: ride(i).length,
                  sha256: 'x',
                },
              },
            },
          },
        },
      });
      ids.push(event.eventId);
    }
    return ids;
  };

  const archive = async () => {
    const response = new PassThrough();
    const [bytes] = await Promise.all([
      buffer(response),
      service.write(USER_ID, response),
    ]);
    const entries = new AdmZip(bytes).getEntries();
    return new Map(entries.map((entry) => [entry.entryName, entry.getData()]));
  };

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    service = new ActivityFileExportService(
      prisma,
      storage as unknown as StorageService,
    );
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
    await prisma.activityFile.deleteMany();
    storage.isEnabled.mockReset().mockReturnValue(true);
    storage.get
      .mockReset()
      .mockImplementation(async (key: string) =>
        Readable.from([ride(Number(key.split('/')[1]))]),
      );
  });

  it('puts every file in the archive, byte for byte', async () => {
    const [a, b, c] = await addRides(3);

    const files = await archive();
    expect([...files.keys()]).toEqual([
      `2026-05-01-Morning-ride-${a}.gpx`,
      `2026-05-01-Morning-ride-${b}.fit`,
      `2026-05-01-Morning-ride-${c}.fit`,
    ]);
    expect([...files.values()]).toEqual([ride(0), ride(1), ride(2)]);
    expect(await service.summary(USER_ID)).toEqual({
      count: 3,
      size: ride(0).length * 3,
    });
  });

  it('leaves out the files of the athletes a coach follows', async () => {
    await addRides(1);
    expect(await service.summary(COACH_USER_ID)).toEqual({ count: 0, size: 0 });
  });

  it('takes an activity from before 1970, as a watch without its clock dates them', async () => {
    const [eventId] = await addRides(2);
    await prisma.event.update({
      where: { eventId },
      data: { startDate: new Date('1969-12-31T12:00:00Z') },
    });

    const files = await archive();
    expect(files.get(`1969-12-31-Morning-ride-${eventId}.gpx`)).toEqual(
      ride(0),
    );
    expect(files.size).toBe(2);
  });

  it('has nothing to offer without a bucket', async () => {
    await addRides(1);
    storage.isEnabled.mockReturnValue(false);
    expect(await service.summary(USER_ID)).toEqual({ count: 0, size: 0 });
  });

  it('goes on without a file the bucket lost, and names it', async () => {
    const [, lost] = await addRides(3);
    const get = storage.get.getMockImplementation()!;
    storage.get.mockImplementation(async (key: string) => {
      if (key === 'activity-files/1')
        throw new NoSuchKey({ message: 'gone', $metadata: {} });
      return get(key);
    });

    const files = await archive();
    expect(files.size).toBe(3);
    expect(files.get('missing.txt')?.toString()).toContain(
      `2026-05-01-Morning-ride-${lost}.fit`,
    );
  });

  it.each([
    ['refuses', async () => Promise.reject(new Error('bucket down'))],
    [
      'stops halfway through a file',
      async () =>
        Readable.from(
          (async function* () {
            yield Buffer.from('half');
            throw new Error('bucket down');
          })(),
        ),
    ],
  ])('cuts the download when the bucket %s', async (_, fail) => {
    await addRides(3);
    const get = storage.get.getMockImplementation()!;
    storage.get.mockImplementation(async (key: string) =>
      key === 'activity-files/1' ? fail() : get(key),
    );

    const response = new PassThrough();
    const received = buffer(response);
    received.catch(() => undefined);
    await service.write(USER_ID, response);

    await expect(received).rejects.toThrow();
    // Not one wait per remaining file
    expect(storage.get).toHaveBeenCalledTimes(2);
  });

  it('reads the bucket no faster than the client downloads', async () => {
    // Random bytes do not compress: they fill the buffers on the way
    storage.get.mockImplementation(async () =>
      Readable.from([randomBytes(500_000)]),
    );
    await addRides(10);

    const response = new PassThrough();
    const done = service.write(USER_ID, response);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(storage.get.mock.calls.length).toBeLessThanOrEqual(2);

    // The client leaves: the export stops instead of waiting for ever
    response.destroy();
    await done;
    expect(storage.get.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('lets go of each file once it is sent', async () => {
    setFlagsFromString('--expose_gc');
    const gc = runInNewContext('gc') as () => void;
    const held = () => {
      // V8 frees the buffers in the background: on a busy machine, the first
      // pass still counts them, and only the second waits for them to be gone
      gc();
      gc();
      return process.memoryUsage().arrayBuffers;
    };
    const SIZE = 2_000_000;
    const levels: number[] = [];
    // Not a jest.fn(): it would hold on to all it returned
    let reads = 0;
    const get = async () => {
      // A full collection is slow: only before the first and the last file
      if ([1, 20].includes(++reads)) levels.push(held());
      return Readable.from([randomBytes(SIZE)]);
    };
    await addRides(20);

    const response = new PassThrough();
    response.resume();
    await new ActivityFileExportService(prisma, {
      get,
    } as unknown as StorageService).write(USER_ID, response);

    expect(reads).toBe(20);
    expect(levels[1] - levels[0]).toBeLessThan(5 * SIZE);
    // Four full collections of the heap a hundred suites share: seconds on CI
  }, 30_000);
});
