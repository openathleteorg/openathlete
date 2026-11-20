import {
  SPARKS_ROUTE_BADGE,
  SPARKS_SEGMENT_RECORD,
  SPARKS_WELCOME,
} from '@openathlete/shared';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { WorldProgressService } from './world-progress.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const SPRINT = 'sprint:seafront-east:f:0';
const sprint = (timeMs: number) => ({
  segmentId: SPRINT,
  timeMs,
  distanceM: 350,
  gainM: 0,
  avgPowerW: 800,
});

describe('World progress (PostgreSQL)', () => {
  let prisma: PrismaService;
  let world: WorldProgressService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    world = new WorldProgressService(prisma);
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
  });

  const rider = async (firstName: string) =>
    (
      await prisma.user.create({
        data: {
          email: `${firstName}@example.com`,
          password: 'hash',
          firstName,
          lastName: 'Rider',
        },
      })
    ).userId;

  it('starts once, with the welcome Sparks and what the rider wears', async () => {
    const me = await rider('Ana');
    const first = await world.start(me, [
      'frame:climber',
      'frame:gravel',
      'jersey:2f7fe0',
      'nothing:at-all',
    ]);
    expect(first.started).toBe(true);
    expect(first.sparks).toBe(SPARKS_WELCOME);
    // One per kind, priced items only: the free ones are everyone's
    expect(first.owned).toEqual(['frame:climber']);
    const again = await world.start(me, ['wheels:disc']);
    expect(again.sparks).toBe(SPARKS_WELCOME);
    expect(again.owned).toEqual(['frame:climber']);
  });

  it('credits no more than the time since the last credit can earn', async () => {
    const me = await rider('Ana');
    await world.start(me, []);
    // Just started: no time ridden yet
    expect((await world.credit(me, 500)).credited).toBe(0);
    await prisma.worldWallet.update({
      where: { userId: me },
      data: { lastCreditAt: new Date(Date.now() - 10 * 60000) },
    });
    const result = await world.credit(me, 500);
    expect(result.credited).toBe(150);
    expect(result.sparks).toBe(SPARKS_WELCOME + result.credited);
  });

  it('pays a record once, ranks the riders, names the podium', async () => {
    const [ana, ben, cleo] = [
      await rider('Ana'),
      await rider('Ben'),
      await rider('Cleo'),
    ];
    await world.start(ana, []);
    await world.effort(ben, sprint(30000));
    await world.effort(cleo, sprint(34000));

    const first = await world.effort(ana, sprint(33000));
    expect(first.record).toBe(true);
    expect(first.previousRank).toBeNull();
    expect(first.rank).toBe(2);
    expect(first.riders).toBe(3);
    expect(first.sparksAwarded).toBe(SPARKS_SEGMENT_RECORD);
    expect(first.sparks).toBe(SPARKS_WELCOME + SPARKS_SEGMENT_RECORD);

    // Slower: no record, no Sparks, the best kept
    const slower = await world.effort(ana, sprint(36000));
    expect(slower.record).toBe(false);
    expect(slower.sparksAwarded).toBe(0);
    expect(slower.leaderboard.myBestMs).toBe(33000);

    // Faster than everyone: first, up from second
    const best = await world.effort(ana, sprint(29000));
    expect(best).toMatchObject({ record: true, previousRank: 2, rank: 1 });
    expect(best.leaderboard.rows.map((r) => [r.rank, r.name, r.me])).toEqual([
      [1, 'Ana R.', true],
      [2, 'Ben R.', false],
      [3, 'Cleo R.', false],
    ]);
    expect(best.leaderboard.times).toEqual([29000, 30000, 34000]);
  });

  it('turns down an impossible time', async () => {
    const me = await rider('Ana');
    await expect(world.effort(me, sprint(8000))).rejects.toThrow('Implausible');
    expect(await prisma.worldEffort.count()).toBe(0);
  });

  it('gives a route its badge once', async () => {
    const me = await rider('Ana');
    await world.start(me, []);
    const route = {
      routeId: 'harbour',
      distanceM: 5200,
      movingS: 600,
      lengthM: 5150,
    };
    const first = await world.badge(me, route);
    expect(first).toMatchObject({
      earned: true,
      sparksAwarded: SPARKS_ROUTE_BADGE,
    });
    const again = await world.badge(me, route);
    expect(again).toMatchObject({ earned: false, sparksAwarded: 0 });
    expect((await world.progress(me)).badges.map((b) => b.routeId)).toEqual([
      'harbour',
    ]);
    await expect(
      world.badge(me, { ...route, distanceM: 3000 }),
    ).rejects.toThrow();
  });

  it('sells an item for its price, once, never on credit', async () => {
    const me = await rider('Ana');
    await world.start(me, []);
    // 100 welcome Sparks: a 120 jersey is out of reach
    await expect(world.purchase(me, 'jersey:e2432f')).rejects.toThrow(
      'Not enough',
    );
    await prisma.worldWallet.update({
      where: { userId: me },
      data: { sparks: 200 },
    });
    // Two purchases at once: the balance pays one 90 jersey and one 100
    // paint, never more than it holds
    await Promise.allSettled([
      world.purchase(me, 'jersey:ff8c5c'),
      world.purchase(me, 'bike:e2432f'),
      world.purchase(me, 'bike:6ec1fc'),
    ]);
    const after = await world.progress(me);
    const spent = 200 - after.sparks;
    expect(after.sparks).toBeGreaterThanOrEqual(0);
    expect(spent).toBe(
      after.owned.reduce(
        (sum, id) =>
          sum +
          ({ 'jersey:ff8c5c': 90, 'bike:e2432f': 100, 'bike:6ec1fc': 100 }[
            id
          ] ?? 0),
        0,
      ),
    );
    await expect(world.purchase(me, after.owned[0])).rejects.toThrow(
      'Already owned',
    );
    // Free items need no purchase
    expect((await world.purchase(me, 'frame:aero')).sparks).toBe(after.sparks);
  });
});
