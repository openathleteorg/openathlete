import {
  SPARKS_SEGMENT_RECORD,
  SPARKS_WEEK_GOAL,
  SPARKS_WELCOME,
  dayOf,
  levelFloor,
  weekChallenges,
  weekStart,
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
  avgPowerW: 800,
});

const credit = (sparks: number, riding = {}) => ({
  sparks,
  ridingS: 0,
  distanceM: 0,
  ascentM: 0,
  ...riding,
});
const DAY_MS = 86_400_000;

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
      'design:stripes',
      'design:sash',
      'jersey:2f7fe0',
      'nothing:at-all',
    ]);
    expect(first.started).toBe(true);
    expect(first.sparks).toBe(SPARKS_WELCOME);
    // One per kind, priced items only: the free ones are everyone's
    expect(first.owned).toEqual(['design:stripes']);
    const again = await world.start(me, ['wheels:shallow']);
    expect(again.sparks).toBe(SPARKS_WELCOME);
    expect(again.owned).toEqual(['design:stripes']);
  });

  it('credits no more than the time since the last credit can earn', async () => {
    const me = await rider('Ana');
    await world.start(me, []);
    // Just started: no time ridden yet
    expect((await world.credit(me, credit(500))).credited).toBe(0);
    await prisma.worldWallet.update({
      where: { userId: me },
      data: { lastCreditAt: new Date(Date.now() - 10 * 60000) },
    });
    const result = await world.credit(me, credit(500));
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

    // Riding it again takes going round: the next times come later
    const later = () =>
      prisma.worldEffort.updateMany({
        where: { userId: ana },
        data: { createdAt: new Date(Date.now() - 600_000) },
      });
    await expect(world.effort(ana, sprint(32000))).rejects.toThrow('too soon');
    await later();

    // Slower: no record, no Sparks, the best kept
    const slower = await world.effort(ana, sprint(36000));
    expect(slower.record).toBe(false);
    expect(slower.sparksAwarded).toBe(0);
    expect(slower.leaderboard.myBestMs).toBe(33000);

    await later();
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

  it('pays the same minutes once to two credits at once', async () => {
    const me = await rider('Ana');
    await world.start(me, []);
    await prisma.worldWallet.update({
      where: { userId: me },
      data: { lastCreditAt: new Date(Date.now() - 10 * 60000) },
    });
    const results = await Promise.all([
      world.credit(me, credit(500)),
      world.credit(me, credit(500)),
    ]);
    expect(results.reduce((sum, r) => sum + r.credited, 0)).toBe(150);
    expect((await world.progress(me)).sparks).toBe(SPARKS_WELCOME + 150);
  });

  it('pays nothing for a route or a segment not on the island', async () => {
    const me = await rider('Ana');
    await world.start(me, []);
    await expect(
      world.badge(me, { routeId: 'made-up', distanceM: 9000, movingS: 900 }),
    ).rejects.toThrow();
    await expect(
      world.effort(me, { ...sprint(30000), segmentId: 'sprint:made-up:f:0' }),
    ).rejects.toThrow('Implausible');
    expect((await world.progress(me)).sparks).toBe(SPARKS_WELCOME);
  });

  it('keeps from a first visit what the free editor offered, no more', async () => {
    const me = await rider('Ana');
    const progress = await world.start(me, [
      'jersey:e2432f',
      // To save for, and a level's: never given for saying one wears them
      'bike:d4af37',
      'frame:climber',
      'wheels:disc',
    ]);
    expect(progress.owned).toEqual(['jersey:e2432f']);
  });

  it('gives a route its badge once', async () => {
    const me = await rider('Ana');
    await world.start(me, []);
    const route = {
      routeId: 'harbour',
      distanceM: 5200,
      movingS: 600,
    };
    const first = await world.badge(me, route);
    expect(first).toMatchObject({
      earned: true,
      // The harbour loop: a short route
      sparksAwarded: 100,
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

  /** As if the last credit was this long ago, minutes */
  const lastCreditAgo = (userId: number, minutes: number) =>
    prisma.worldWallet.update({
      where: { userId },
      data: { lastCreditAt: new Date(Date.now() - minutes * 60000) },
    });

  it('counts the riding toward the week, held to what the time allows', async () => {
    const me = await rider('Ana');
    await world.start(me, []);
    await lastCreditAgo(me, 10);
    // Claims an hour, 99 km and 3 km of climbing in ten minutes
    await world.credit(
      me,
      credit(100, { ridingS: 3600, distanceM: 99_000, ascentM: 2999 }),
    );
    const [day] = await prisma.worldRideDay.findMany({ where: { userId: me } });
    expect(day.ridingS).toBeGreaterThanOrEqual(599);
    expect(day.ridingS).toBeLessThanOrEqual(601);
    expect(day.distanceM).toBeLessThanOrEqual(601 * 25);
    expect(day.ascentM).toBeLessThanOrEqual(Math.ceil((601 / 3600) * 2600));
    // Ten minutes: not yet a day that counts
    expect((await world.progress(me)).week.days).toBe(0);
  });

  it('pays each of the week’s goals once, when reached', async () => {
    const me = await rider('Ana');
    await world.start(me, []);
    const now = new Date();
    const monday = weekStart(now).getTime();
    // Three days of riding this week, more than any challenge asks, and
    // climbs and sprints to spare
    await prisma.worldRideDay.createMany({
      data: [0, 1, 2].map((i) => ({
        userId: me,
        day: dayOf(new Date(monday + i * DAY_MS)),
        ridingS: 3 * 3600,
        distanceM: 100_000,
        ascentM: 1500,
      })),
    });
    await prisma.worldEffort.createMany({
      data: Array.from({ length: 12 }, (_, i) => [
        { userId: me, segmentId: `climb:col-${i}:f:0`, timeMs: 600000 },
        { userId: me, segmentId: `sprint:quay-${i}:f:0`, timeMs: 30000 },
      ]).flat(),
    });
    await lastCreditAgo(me, 1);
    const result = await world.credit(me, credit(10, { ridingS: 60 }));
    const challenges = weekChallenges(now);
    const paid =
      challenges.reduce((sum, c) => sum + c.sparks, 0) + SPARKS_WEEK_GOAL;
    expect(result.completed.map((c) => c.id).sort()).toEqual(
      [
        ...challenges.map((c) => c.id),
        `${challenges[0].id.split(':')[0]}:week`,
      ].sort(),
    );
    expect(result.sparks).toBe(SPARKS_WELCOME + result.credited + paid);

    // Reached already: nothing more
    await lastCreditAgo(me, 1);
    const again = await world.credit(me, credit(0, { ridingS: 60 }));
    expect(again.completed).toEqual([]);
    const progress = await world.progress(me);
    expect(progress.week.challenges.every((c) => c.done)).toBe(true);
    expect(progress.week.days).toBe(3);
    expect(progress.level.level).toBeGreaterThan(1);
  });

  it('keeps the streak of weeks with two days ridden', async () => {
    const me = await rider('Ana');
    await world.start(me, []);
    const monday = weekStart(new Date()).getTime();
    // The three weeks before this one, twice each
    const days = [1, 2, 3].flatMap((weeks) => [
      new Date(monday - weeks * 7 * DAY_MS),
      new Date(monday - weeks * 7 * DAY_MS + 2 * DAY_MS),
    ]);
    await prisma.worldRideDay.createMany({
      data: days.map((day) => ({ userId: me, day, ridingS: 1800 })),
    });
    expect((await world.progress(me)).week.streak).toBe(3);
  });

  it('counts a ride on the day it is on the rider’s own clock', async () => {
    // 25 hours apart: never the same date, whenever the test runs
    const zones = ['Pacific/Kiritimati', 'Pacific/Pago_Pago'];
    const days: string[] = [];
    for (const [index, timeZone] of zones.entries()) {
      const me = await rider(`Zoe${index}`);
      await prisma.user.update({ where: { userId: me }, data: { timeZone } });
      await world.start(me, []);
      await lastCreditAgo(me, 20);
      await world.credit(me, credit(100, { ridingS: 1200 }));
      const [day] = await prisma.worldRideDay.findMany({
        where: { userId: me },
      });
      const local = new Intl.DateTimeFormat('en-CA', { timeZone }).format(
        new Date(),
      );
      expect(day.day.toISOString().slice(0, 10)).toBe(local);
      // Twenty minutes: a day that counts, in the week that is theirs
      expect((await world.progress(me)).week.days).toBe(1);
      days.push(local);
    }
    expect(days[0]).not.toBe(days[1]);
  });

  it('sells an item only from its level on', async () => {
    const me = await rider('Ana');
    await world.start(me, []);
    // Level 11: the gravel frame opens at 12
    await prisma.worldWallet.update({
      where: { userId: me },
      data: { sparks: 10_000, lifetime: levelFloor(11) },
    });
    await expect(world.purchase(me, 'frame:gravel')).rejects.toThrow(
      'Level too low',
    );
    await prisma.worldWallet.update({
      where: { userId: me },
      data: { lifetime: levelFloor(12) },
    });
    const after = await world.purchase(me, 'frame:gravel');
    expect(after.owned).toContain('frame:gravel');
    expect(after.level.level).toBe(12);
  });
});
