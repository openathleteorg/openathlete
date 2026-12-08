import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { MetricService } from './metric.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

describe('daily values from Apple Health (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: MetricService;
  const emit = jest.fn();

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    service = new MetricService(prisma, new CaslAbilityFactory(), {
      emit,
    } as never);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    emit.mockClear();
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "user" (user_id, email, password, first_name, last_name, updated_at)
       VALUES (1, 'runner@example.test', 'x', 'Runner', 'One', now()),
              (2, 'coach@example.test', 'x', 'Coach', 'Two', now())`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO athlete (athlete_id, user_id, updated_at) VALUES (10, 1, now())`,
    );
  });

  const runner = { userId: 1 } as AuthUser;

  it('saves each day as an Apple Health value, replacing the day before', async () => {
    await prisma.athleteMetric.create({
      data: {
        athleteId: 10,
        type: 'WEIGHT',
        date: new Date('2026-12-01'),
        value: 71,
      },
    });

    const result = await service.importAppleHealth(runner, {
      metrics: [
        { type: 'WEIGHT' as never, date: '2026-12-01', value: 70.456 },
        { type: 'SNAPSHOT_SDNN' as never, date: '2026-12-01', value: 48.2 },
        { type: 'SLEEP_DURATION' as never, date: '2026-12-02', value: 7.5 },
      ],
    });

    expect(result).toEqual({ saved: 3 });
    const saved = await prisma.athleteMetric.findMany({
      // Types sort in the enum's order
      orderBy: [{ date: 'asc' }, { type: 'asc' }],
      select: { type: true, date: true, value: true, source: true },
    });
    expect(saved).toEqual([
      {
        type: 'WEIGHT',
        date: new Date('2026-12-01'),
        value: 70.46,
        source: 'APPLE_HEALTH',
      },
      {
        type: 'SNAPSHOT_SDNN',
        date: new Date('2026-12-01'),
        value: 48.2,
        source: 'APPLE_HEALTH',
      },
      {
        type: 'SLEEP_DURATION',
        date: new Date('2026-12-02'),
        value: 7.5,
        source: 'APPLE_HEALTH',
      },
    ]);
  });

  it('recomputes the load once resting heart rate completes the profile', async () => {
    await prisma.athleteMetric.create({
      data: {
        athleteId: 10,
        type: 'HR_MAX',
        date: new Date('2026-11-01'),
        value: 190,
      },
    });

    await service.importAppleHealth(runner, {
      metrics: [{ type: 'HR_REST' as never, date: '2026-12-01', value: 48 }],
    });
    await service.importAppleHealth(runner, {
      metrics: [{ type: 'HR_REST' as never, date: '2026-12-02', value: 47 }],
    });

    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('refuses a user without an athlete profile', async () => {
    await expect(
      service.importAppleHealth({ userId: 2 } as AuthUser, { metrics: [] }),
    ).rejects.toThrow('Forbidden');
  });
});
