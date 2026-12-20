import { ForbiddenException } from '@nestjs/common';

import {
  ActivityStream,
  SPORT_TYPE,
  decodeTrack,
  tileBounds,
  tileKey,
  tileOf,
} from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import {
  DELETED_ATHLETE_ID,
  DELETED_USER_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { TilesBackfillService } from 'src/modules/queue/services/tiles-backfill.service';

import { compressActivityStream } from '../helpers/activity-stream';
import {
  TILES_VERSION,
  TilesProcessor,
} from './pipeline/processors/tiles.processor';
import { TileExplorerService } from './tile-explorer.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

// The fixture's run 3501, on event 3002 of athlete 2001, on 6 January 2026
const RUN_ID = 3501;
/** North-west tile of the ground the tests cover */
const X = 8690;
const Y = 5730;

/** The middle of a tile */
const centre = (x: number, y: number): [number, number] => {
  const [[south, west], [north, east]] = tileBounds(x, y);
  return [(south + north) / 2, (west + east) / 2];
};

/** A recording through the middles of tiles, a point every 100 m or so */
const through = (...tiles: [number, number][]) => {
  const latlng: [number, number][] = [];
  tiles
    .map(([x, y]) => centre(x, y))
    .forEach((to, index, all) => {
      if (index === 0) return void latlng.push(to);
      const from = all[index - 1];
      for (let step = 1; step <= 20; step++) {
        latlng.push([
          from[0] + ((to[0] - from[0]) * step) / 20,
          from[1] + ((to[1] - from[1]) * step) / 20,
        ]);
      }
    });
  return compressActivityStream({
    time: latlng.map((_, i) => i * 30),
    latlng,
  } as ActivityStream) as object;
};

/** West to east along each row in turn: every tile of a block */
const sweep = (width: number, height: number) =>
  Array.from({ length: height }, (_, row) =>
    Array.from({ length: width }, (_, column): [number, number] => [
      X + (row % 2 ? width - 1 - column : column),
      Y + row,
    ]),
  ).flat();

describe('tile explorer (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: TileExplorerService;
  let backfill: TilesBackfillService;
  const athlete = {
    userId: DELETED_USER_ID,
    email: 'athlete@example.com',
    athlete: { athleteId: DELETED_ATHLETE_ID },
    coachAthletes: [],
  } as unknown as AuthUser;
  const stranger = {
    userId: 999_001,
    email: 'stranger@example.com',
    athlete: null,
    coachAthletes: [],
  } as unknown as AuthUser;
  const query = {
    athleteId: DELETED_ATHLETE_ID,
    from: new Date('2026-01-01T00:00:00Z'),
    to: new Date('2026-12-31T23:59:59Z'),
  };

  /** One more activity of the athlete, with its recording */
  const record = (
    id: number,
    day: string,
    sport: 'RUNNING' | 'CYCLING' | 'VIRTUAL_RIDE',
    stream: object | null,
  ) =>
    prisma.event.create({
      data: {
        eventId: id,
        name: `Outing ${id}`,
        type: 'ACTIVITY',
        startDate: new Date(`${day}T08:00:00Z`),
        endDate: new Date(`${day}T09:00:00Z`),
        athleteId: DELETED_ATHLETE_ID,
        activity: {
          create: {
            eventActivityId: id,
            distance: 1000,
            elevationGain: 0,
            movingTime: 3600,
            averageSpeed: 3,
            maxSpeed: 4,
            externalId: `outing-${id}`,
            sport,
            ...(stream ? { stream } : {}),
          },
        },
      },
    });

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    service = new TileExplorerService(prisma, new CaslAbilityFactory());
    backfill = new TilesBackfillService(prisma, new TilesProcessor(prisma));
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
  });

  it('reads the tiles of the recordings stored, once each', async () => {
    await prisma.eventActivity.update({
      where: { eventActivityId: RUN_ID },
      data: { stream: through([X, Y], [X + 1, Y], [X + 2, Y]) },
    });
    await record(9001, '2026-02-01', 'RUNNING', null);

    expect(await backfill.run()).toBe(1);
    expect(
      await prisma.activityTiles.findUniqueOrThrow({
        where: { eventActivityId: RUN_ID },
      }),
    ).toMatchObject({
      tiles: [tileKey(X, Y), tileKey(X + 1, Y), tileKey(X + 2, Y)],
      version: TILES_VERSION,
    });
    // Nothing left to read, and an activity without a recording is no work
    expect(await backfill.run()).toBe(0);
    expect(await prisma.activityTiles.count()).toBe(1);
  });

  it('reads again what an older version read', async () => {
    await prisma.eventActivity.update({
      where: { eventActivityId: RUN_ID },
      data: { stream: through([X, Y], [X + 1, Y]) },
    });
    await prisma.activityTiles.create({
      data: { eventActivityId: RUN_ID, tiles: [1], version: 0 },
    });
    expect(await backfill.run()).toBe(1);
    expect(
      (
        await prisma.activityTiles.findUniqueOrThrow({
          where: { eventActivityId: RUN_ID },
        })
      ).tiles,
    ).toEqual([tileKey(X, Y), tileKey(X + 1, Y)]);
  });

  it('gives the tiles, the square, the cluster and what each year added', async () => {
    // 2025: a block of 5 by 5. 2026: the fixture's run adds a row east of it
    await record(9001, '2025-06-01', 'CYCLING', through(...sweep(5, 5)));
    await prisma.eventActivity.update({
      where: { eventActivityId: RUN_ID },
      data: { stream: through([X + 4, Y], [X + 5, Y], [X + 6, Y]) },
    });
    await backfill.run();

    const all = await service.getTiles(athlete, query);
    expect(all.tiles).toHaveLength(27);
    expect(all.square).toEqual({ x: X, y: Y, size: 5 });
    expect(all.cluster).toHaveLength(9);
    expect(all.years).toEqual([
      { year: 2025, tiles: 25 },
      { year: 2026, tiles: 2 },
    ]);
    // New in 2026: the tile the ride had been through is not
    expect(all.newTiles).toEqual([tileKey(X + 5, Y), tileKey(X + 6, Y)]);
    expect(all.pending).toBe(0);

    const runs = await service.getTiles(athlete, {
      ...query,
      sport: SPORT_TYPE.RUNNING,
    });
    expect(runs.tiles).toHaveLength(3);
    expect(runs.square?.size).toBe(1);
    expect(runs.cluster).toEqual([]);
  });

  it('counts no tile for a virtual outing, and says what is not read yet', async () => {
    await record(9001, '2026-03-01', 'VIRTUAL_RIDE', through(...sweep(3, 3)));
    await record(9002, '2026-03-02', 'RUNNING', through([X, Y], [X, Y + 1]));
    expect((await service.getTiles(athlete, query)).pending).toBe(1);

    await backfill.run();
    const tiles = await service.getTiles(athlete, query);
    expect(tiles.tiles).toEqual([tileKey(X, Y), tileKey(X, Y + 1)]);
    expect(tiles.pending).toBe(0);
  });

  it('forgets the tiles with their activity', async () => {
    await record(9001, '2026-03-02', 'RUNNING', through([X, Y], [X + 1, Y]));
    await backfill.run();
    expect(await prisma.activityTiles.count()).toBe(1);
    await prisma.eventActivity.delete({ where: { eventActivityId: 9001 } });
    expect(await prisma.activityTiles.count()).toBe(0);
  });

  it('gives the lines of the period for the heatmap, oldest first', async () => {
    await record(9001, '2025-06-01', 'CYCLING', through([X, Y], [X + 3, Y]));
    await record(9002, '2026-03-02', 'CYCLING', through([X, Y], [X, Y + 2]));
    await record(9003, '2026-02-01', 'RUNNING', through([X, Y], [X + 1, Y]));
    await record(
      9004,
      '2026-03-03',
      'VIRTUAL_RIDE',
      through([X, Y], [X, Y + 1]),
    );
    await record(9005, '2026-03-04', 'RUNNING', through([X, Y], [X + 2, Y]));
    expect((await service.getHeatmap(athlete, query)).pending).toBe(3);

    await backfill.run();
    const heatmap = await service.getHeatmap(athlete, query);
    expect(heatmap.pending).toBe(0);
    // 2025 is outside the period, a virtual ride has no line
    expect(heatmap.activities.map((a) => a.eventId)).toEqual([
      9003, 9002, 9005,
    ]);
    expect(heatmap.activities[0]).toMatchObject({
      name: 'Outing 9003',
      sport: 'RUNNING',
      startDate: '2026-02-01T08:00:00.000Z',
    });
    // A straight recording: its two ends only
    const [line] = decodeTrack(heatmap.activities[0].track);
    expect(line).toHaveLength(2);
    expect(line[0][0]).toBeCloseTo(centre(X, Y)[0], 4);

    const rides = await service.getHeatmap(athlete, {
      ...query,
      sport: SPORT_TYPE.CYCLING,
    });
    expect(rides.activities.map((a) => a.eventId)).toEqual([9002]);
    await expect(service.getHeatmap(stranger, query)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('shows where an athlete trains to those who may read them only', async () => {
    await expect(service.getTiles(stranger, query)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(tileOf(...centre(X, Y))).toEqual({ x: X, y: Y });
  });
});
