import { ForbiddenException, NotFoundException } from '@nestjs/common';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { MetricService } from './metric.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

describe('metric summary queries (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: MetricService;
  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    service = new MetricService(prisma, new CaslAbilityFactory());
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
  const person = async (name: string) => {
    const result = await prisma.user.create({
      data: {
        email: `${name}@example.test`,
        password: 'hash',
        firstName: name,
        lastName: 'Test',
        athlete: { create: {} },
      },
      select: {
        userId: true,
        email: true,
        athlete: { select: { athleteId: true } },
      },
    });
    return {
      userId: result.userId,
      email: result.email,
      athleteId: result.athlete!.athleteId,
    };
  };
  const owner = (p: {
    userId: number;
    email: string;
    athleteId: number;
  }): AuthUser => ({
    userId: p.userId,
    email: p.email,
    athlete: { athleteId: p.athleteId },
    coachAthletes: [],
  });

  it('preserves the latest date and most recently updated entry as different summaries', async () => {
    const athlete = await person('athlete');
    const user = owner(athlete);
    const create = (
      type: 'WEIGHT' | 'HR_REST' | 'HR_MAX',
      date: string,
      updatedAt: string,
      value: number,
    ) =>
      prisma.athleteMetric.create({
        data: {
          athleteId: athlete.athleteId,
          type,
          date: new Date(date),
          updatedAt: new Date(updatedAt),
          value,
          notes: 'synthetic',
          source: 'GARMIN',
        },
      });
    const newestDate = await create('WEIGHT', '2026-12-20', '2026-12-20', 71);
    const editedHistory = await create(
      'WEIGHT',
      '2026-12-01',
      '2026-12-22',
      72,
    );
    const resting = await create('HR_REST', '2026-12-19', '2026-12-21', 50);
    await create('HR_REST', '2026-12-18', '2026-12-21', 51);
    const maximum = await create('HR_MAX', '2026-12-10', '2026-12-19', 186);
    const another = await person('another');
    await prisma.athleteMetric.create({
      data: {
        athleteId: another.athleteId,
        type: 'WEIGHT',
        date: new Date('2026-12-23'),
        value: 99,
      },
    });
    expect(await service.getLatestMetrics(user)).toEqual({
      WEIGHT: newestDate,
      HR_REST: resting,
      HR_MAX: maximum,
    });
    expect(await service.getRecentlyUpdatedMetrics(user)).toEqual([
      editedHistory,
      resting,
      maximum,
    ]);
  });

  it('returns empty summaries and enforces the existing athlete read permissions', async () => {
    const coach = await person('coach');
    const linked = await person('linked');
    const unlinked = await person('unlinked');
    await prisma.coachAthlete.create({
      data: { userId: coach.userId, athleteId: linked.athleteId },
    });
    const user: AuthUser = {
      ...owner(coach),
      coachAthletes: [{ athleteId: linked.athleteId }],
    };
    expect(await service.getLatestMetrics(user)).toEqual({});
    expect(
      await service.getRecentlyUpdatedMetrics(user, linked.athleteId),
    ).toEqual([]);
    for (const read of [
      service.getLatestMetrics.bind(service),
      service.getRecentlyUpdatedMetrics.bind(service),
    ]) {
      await expect(read(user, unlinked.athleteId)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      await expect(read(user, 999999)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    }
  });
});
