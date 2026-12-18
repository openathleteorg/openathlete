import { ForbiddenException } from '@nestjs/common';

import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { AccountDeletionService } from 'src/modules/auth/services/account-deletion.service';
import { CaslAbilityFactory } from 'src/modules/auth/services/casl-ability.factory';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { SleepNightService } from './sleep-night.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

describe('SleepNightService (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: SleepNightService;
  let athlete: AuthUser;
  let athleteId: number;

  // 23:34 to 04:17
  const startAt = new Date('2026-12-17T22:34:00Z');
  const endAt = new Date('2026-12-18T03:17:00Z');
  const start = startAt.getTime() / 1000;
  const night = (heartRate: [number, number][]) => ({
    day: '2026-12-18',
    startAt,
    endAt,
    utcOffsetMinutes: 60,
    heartRate,
  });

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    service = new SleepNightService(prisma, new CaslAbilityFactory());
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
    const user = await prisma.user.create({
      data: {
        email: 'sleeper@example.com',
        password: 'x',
        firstName: 'Giulia',
        lastName: 'Rossi',
        athlete: { create: {} },
      },
      include: { athlete: true },
    });
    athleteId = user.athlete!.athleteId;
    athlete = { userId: user.userId, athlete: { athleteId } } as AuthUser;
  });

  it('keeps one night per source, replaced when sent again', async () => {
    await service.save(athleteId, 'GARMIN', night([[start + 60, 52]]));
    await service.save(
      athleteId,
      'GARMIN',
      night([
        [start + 60, 52],
        [start + 3600, 45],
      ]),
    );
    await service.save(athleteId, 'POLAR', night([]));

    expect(await prisma.sleepNight.count()).toBe(2);
    const { night: shown } = await service.getNight(athlete);
    // The source with a curve wins the day
    expect(shown).toMatchObject({
      date: '2026-12-18',
      source: 'GARMIN',
      hrMin: 45,
      hrMinAt: new Date((start + 3600) * 1000).toISOString(),
      heartRate: [
        [60, 52],
        [3600, 45],
      ],
      stages: null,
    });
  });

  it('steps from one night to the next', async () => {
    await service.save(athleteId, 'GARMIN', night([]));
    await service.save(athleteId, 'GARMIN', {
      ...night([]),
      day: '2026-12-15',
    });
    expect(
      await service.getNight(athlete, undefined, '2026-12-18'),
    ).toMatchObject({
      previousDate: '2026-12-15',
      nextDate: null,
    });
    expect(
      await service.getNight(athlete, undefined, '2026-12-16'),
    ).toMatchObject({
      night: null,
      previousDate: '2026-12-15',
      nextDate: '2026-12-18',
    });
  });

  it('shows a night to the athlete’s coach and to no one else', async () => {
    await service.save(athleteId, 'GARMIN', night([[start, 50]]));
    const coach = await prisma.user.create({
      data: {
        email: 'coach@example.com',
        password: 'x',
        firstName: 'Marta',
        lastName: 'B',
      },
    });
    const asCoach = {
      userId: coach.userId,
      coachAthletes: [{ athleteId }],
    } as unknown as AuthUser;
    const stranger = {
      userId: coach.userId,
      coachAthletes: [],
    } as unknown as AuthUser;

    expect((await service.getNight(asCoach, athleteId)).night?.hrMin).toBe(50);
    await expect(service.getNight(stranger, athleteId)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('goes with the account', async () => {
    await service.save(athleteId, 'GARMIN', night([[start, 50]]));
    await new AccountDeletionService(prisma, {
      cancelSubscriptionNow: jest.fn(),
    } as never).deleteAccount(athlete.userId);
    expect(await prisma.sleepNight.count()).toBe(0);
  });
});
