import { ForbiddenException } from '@nestjs/common';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import {
  DELETED_ATHLETE_ID,
  DELETED_USER_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { TrainingCheckService } from './training-check.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const NOW = new Date('2026-06-30T12:00:00Z');
/**
 * A day of the last six weeks (from 19 May), and one of the six before
 * (from 7 April), eight weeks earlier
 */
const lately = (day: number) => `2026-06-${String(day).padStart(2, '0')}`;
const before = (day: number) => `2026-04-${String(day + 7).padStart(2, '0')}`;

describe('TrainingCheckService (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: TrainingCheckService;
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

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    const abilities = new CaslAbilityFactory();
    service = new TrainingCheckService(prisma, abilities);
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

  let count = 0;
  /** A run of the athlete, with its profile bands and what a test sets */
  async function run(
    date: string,
    {
      sport = 'TRAIL_RUNNING',
      bands = [],
    }: {
      sport?: 'TRAIL_RUNNING' | 'RUNNING' | 'CYCLING';
      bands?: {
        kind: 'FLAT_POWER' | 'FLAT_SPEED';
        bin: number;
        value: number;
      }[];
    } = {},
  ) {
    const startDate = new Date(`${date}T08:00:00Z`);
    const event = await prisma.event.create({
      data: {
        name: `run ${++count}`,
        type: 'ACTIVITY',
        startDate,
        endDate: new Date(startDate.getTime() + 3600_000),
        athleteId: DELETED_ATHLETE_ID,
        activity: {
          create: {
            sport,
            distance: 10000,
            elevationGain: 300,
            movingTime: 3000,
            averageSpeed: 3,
            maxSpeed: 5,
            externalId: `check-${count}`,
          },
        },
      },
      include: { activity: true },
    });
    await prisma.activityProfileBin.createMany({
      data: bands.map((band) => ({
        ...band,
        seconds: 900,
        eventActivityId: event.activity!.eventActivityId,
      })),
    });
    return event.activity!;
  }

  it('stays open, and says what it needs, without runs', async () => {
    const check = await service.getCheck(athlete, DELETED_ATHLETE_ID, NOW);
    expect(check.split).toEqual(new Date('2026-05-19T12:00:00Z'));
    expect(check.from).toEqual(new Date('2026-04-07T12:00:00Z'));
    expect(check.fitness).toMatchObject({
      status: 'OPEN',
      needed: 6,
      counts: [0, 0],
      change: null,
      runs: [],
    });
  });

  const DAYS = [2, 5, 9, 12, 16, 19, 23];

  it('reads a lower heart rate at the same power as fitter', async () => {
    for (const [index, day] of DAYS.entries()) {
      // 300 to 310 W: about 142 lately, 148 before
      await run(lately(day), {
        bands: [
          { kind: 'FLAT_POWER', bin: 30, value: 141 + (index % 3) },
          { kind: 'FLAT_SPEED', bin: 21, value: 141 },
        ],
      });
      await run(before(day), {
        bands: [
          { kind: 'FLAT_POWER', bin: 30, value: 147 + (index % 3) },
          { kind: 'FLAT_SPEED', bin: 21, value: 141 },
        ],
      });
    }
    // A ride, and a run older than both windows: neither counts
    await run(lately(6), {
      sport: 'CYCLING',
      bands: [{ kind: 'FLAT_POWER', bin: 30, value: 100 }],
    });
    await run('2026-03-01', {
      bands: [{ kind: 'FLAT_POWER', bin: 30, value: 100 }],
    });

    const { fitness } = await service.getCheck(
      athlete,
      DELETED_ATHLETE_ID,
      NOW,
    );
    expect(fitness).toMatchObject({
      status: 'BETTER',
      basis: 'POWER',
      reference: 305,
      counts: [7, 7],
    });
    expect(fitness.change).toBeCloseTo(-6, 6);
    expect(fitness.margin).toBeGreaterThan(0);
    // The course: every run of both windows, oldest first
    expect(fitness.runs).toHaveLength(14);
    expect(fitness.runs[0].date).toEqual(new Date('2026-04-09T08:00:00Z'));
    expect(fitness.runs[13].date).toEqual(new Date('2026-06-23T08:00:00Z'));
    expect(fitness.runs[13].score).toBeLessThan(0);
  });

  it('shows the course but gives no verdict on five runs a window', async () => {
    for (const day of DAYS.slice(0, 5)) {
      await run(lately(day), {
        bands: [{ kind: 'FLAT_POWER', bin: 30, value: 140 }],
      });
      await run(before(day), {
        bands: [{ kind: 'FLAT_POWER', bin: 30, value: 150 }],
      });
    }
    const { fitness } = await service.getCheck(
      athlete,
      DELETED_ATHLETE_ID,
      NOW,
    );
    expect(fitness).toMatchObject({
      status: 'OPEN',
      needed: 6,
      counts: [5, 5],
      change: -10,
    });
    expect(fitness.runs).toHaveLength(10);
  });

  it('falls back on grade-adjusted speed when few runs have power', async () => {
    for (const day of DAYS) {
      await run(lately(day), {
        bands: [{ kind: 'FLAT_SPEED', bin: 21, value: 150 }],
      });
      await run(before(day), {
        bands: [{ kind: 'FLAT_SPEED', bin: 21, value: 150 }],
      });
    }
    await run(lately(24), {
      bands: [
        { kind: 'FLAT_POWER', bin: 30, value: 150 },
        { kind: 'FLAT_SPEED', bin: 21, value: 150 },
      ],
    });
    const { fitness } = await service.getCheck(
      athlete,
      DELETED_ATHLETE_ID,
      NOW,
    );
    expect(fitness).toMatchObject({
      status: 'SAME',
      basis: 'SPEED',
      counts: [8, 7],
    });
    // 10.5 to 11 km/h
    expect(fitness.reference).toBeCloseTo(10.75 / 3.6, 9);
  });

  it('answers for the athlete asking when none is named', async () => {
    const check = await service.getCheck(athlete, undefined, NOW);
    expect(check.fitness.status).toBe('OPEN');
    // A coach without an athlete of their own names one
    await expect(service.getCheck(stranger, undefined, NOW)).rejects.toThrow(
      'Athlete not found',
    );
  });

  it('refuses an athlete the user cannot read', async () => {
    await expect(
      service.getCheck(stranger, DELETED_ATHLETE_ID, NOW),
    ).rejects.toThrow(ForbiddenException);
  });
});
