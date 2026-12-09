import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { MetricType, WorkoutTargetType } from '@openathlete/database';

import { accountFixtureSql } from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const migration = readFileSync(
  join(
    dirname(require.resolve('@openathlete/database/package.json')),
    'prisma/schema/migrations/20261209090000_running_critical_power_power_target/migration.sql',
  ),
  'utf8',
);

// The fixture: a top level step (3301) and a step inside a repeat block (3303)
const TOP_STEP = 3301;
const REPEAT_CHILD_STEP = 3303;

describe('running_critical_power_power_target migration (PostgreSQL)', () => {
  let prisma: PrismaService;

  const addTarget = async (
    stepId: number,
    targetType: WorkoutTargetType,
    metricType: MetricType | null,
  ) =>
    (
      await prisma.workoutStepTarget.create({
        data: {
          targetType,
          metricType,
          targetMin: 0.9,
          targetMax: 1.05,
          stepId,
        },
      })
    ).workoutStepTargetId;

  const targetOf = (targetId: number) =>
    prisma.workoutStepTarget.findUniqueOrThrow({
      where: { workoutStepTargetId: targetId },
      select: {
        targetType: true,
        metricType: true,
        targetMin: true,
        targetMax: true,
      },
    });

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
  });

  it('turns a pace share of running critical power into a power target, nested ones included', async () => {
    const top = await addTarget(TOP_STEP, 'PACE', 'CRITICAL_POWER_RUNNING');
    const nested = await addTarget(
      REPEAT_CHILD_STEP,
      'PACE',
      'CRITICAL_POWER_RUNNING',
    );

    expect(await prisma.$executeRawUnsafe(migration)).toBe(2);

    for (const id of [top, nested])
      expect(await targetOf(id)).toEqual({
        targetType: 'POWER',
        metricType: 'CRITICAL_POWER_RUNNING',
        targetMin: 0.9,
        targetMax: 1.05,
      });
  });

  it('leaves other targets as they are', async () => {
    const others = [
      await addTarget(TOP_STEP, 'PACE', 'VMA'),
      await addTarget(TOP_STEP, 'PACE', null),
      await addTarget(TOP_STEP, 'POWER', 'CRITICAL_POWER_CYCLING'),
      await addTarget(TOP_STEP, 'HEARTRATE', 'HR_MAX'),
    ];
    const before = await Promise.all(others.map(targetOf));

    expect(await prisma.$executeRawUnsafe(migration)).toBe(0);

    expect(await Promise.all(others.map(targetOf))).toEqual(before);
  });

  it('changes nothing when it runs again', async () => {
    const target = await addTarget(TOP_STEP, 'PACE', 'CRITICAL_POWER_RUNNING');

    await prisma.$executeRawUnsafe(migration);
    expect(await prisma.$executeRawUnsafe(migration)).toBe(0);
    expect((await targetOf(target)).targetType).toBe('POWER');
  });
});
