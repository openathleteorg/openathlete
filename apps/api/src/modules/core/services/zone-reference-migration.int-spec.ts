import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { accountFixtureSql } from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const migrationsDir = join(
  dirname(require.resolve('@openathlete/database/package.json')),
  'prisma/schema/migrations',
);
const COLUMN_MIGRATION = '20261209090100_workout_target_zone_reference';
const BACKFILL_MIGRATION =
  '20261209090200_backfill_workout_target_zone_reference';
const migrationFile = (folder: string) =>
  readFileSync(join(migrationsDir, folder, 'migration.sql'), 'utf8');
const backfill = migrationFile(BACKFILL_MIGRATION);

// The fixture: athlete 2001 has heart rate zone 2201 ('Z1'), a top level step
// (3301) and a step inside a repeat block (3303) holding a HEARTRATE target
const TOP_STEP = 3301;
const REPEAT_CHILD_STEP = 3303;

describe('workout_target_zone_reference migration (PostgreSQL)', () => {
  let prisma: PrismaService;

  const addTarget = async (
    stepId: number,
    targetType: 'ZONE' | 'POWER',
    targetValue: number,
  ) =>
    (
      await prisma.workoutStepTarget.create({
        data: { targetType, targetValue, stepId },
      })
    ).workoutStepTargetId;

  const referenceOf = async (targetId: number) =>
    (
      await prisma.workoutStepTarget.findUniqueOrThrow({
        where: { workoutStepTargetId: targetId },
      })
    ).zoneReference;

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
    await prisma.$executeRawUnsafe(
      `INSERT INTO training_zone (training_zone_id, name, description, "index", type, color, athlete_id, updated_at)
       VALUES (2300, 'Sweet spot', '', 0, 'POWER', '#000', 2001, CURRENT_TIMESTAMP)`,
    );
  });

  it('adds the column in a migration of its own, before the backfill', () => {
    const migrations = readdirSync(migrationsDir).sort();
    expect(migrations.indexOf(BACKFILL_MIGRATION)).toBe(
      migrations.indexOf(COLUMN_MIGRATION) + 1,
    );
    expect(migrationFile(COLUMN_MIGRATION)).toContain(
      'ADD COLUMN "zone_reference"',
    );
    expect(migrationFile(COLUMN_MIGRATION)).not.toContain('UPDATE');
    expect(backfill).not.toContain('ALTER TABLE');
  });

  it('names the zone of every ZONE target, nested ones included', async () => {
    const top = await addTarget(TOP_STEP, 'ZONE', 2300);
    const nested = await addTarget(REPEAT_CHILD_STEP, 'ZONE', 2201);

    expect(await prisma.$executeRawUnsafe(backfill)).toBe(2);

    expect(await referenceOf(top)).toEqual({
      type: 'POWER',
      name: 'Sweet spot',
    });
    expect(await referenceOf(nested)).toEqual({
      type: 'HEARTRATE',
      name: 'Z1',
    });
  });

  it('leaves other targets and zones that no longer exist without a name', async () => {
    const power = await addTarget(TOP_STEP, 'POWER', 2300);
    const gone = await addTarget(TOP_STEP, 'ZONE', 9999);

    expect(await prisma.$executeRawUnsafe(backfill)).toBe(0);

    expect(await referenceOf(power)).toBeNull();
    expect(await referenceOf(gone)).toBeNull();
    const [named] = await prisma.$queryRaw<{ count: bigint }[]>`
      SELECT count(*) FROM workout_step_target WHERE zone_reference IS NOT NULL`;
    expect(Number(named.count)).toBe(0);
  });

  it('gives the same names when it runs again', async () => {
    const target = await addTarget(TOP_STEP, 'ZONE', 2201);

    await prisma.$executeRawUnsafe(backfill);
    expect(await prisma.$executeRawUnsafe(backfill)).toBe(1);
    expect(await referenceOf(target)).toEqual({
      type: 'HEARTRATE',
      name: 'Z1',
    });
  });
});
