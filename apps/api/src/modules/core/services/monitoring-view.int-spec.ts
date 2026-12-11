import { ForbiddenException, NotFoundException } from '@nestjs/common';

import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { CustomMetricService } from 'src/modules/monitoring/services/custom-metric.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';

import { MonitoringViewService } from './monitoring-view.service';
import { TrainingLoadService } from './training-load.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const NOW = new Date('2026-12-11T12:00:00Z');
const WAVE = [0, Math.SQRT2, 0, -Math.SQRT2];
const dayOf = (offset: number) =>
  new Date(NOW.getTime() + offset * 86_400_000).toISOString().slice(0, 10);

describe('the monitoring view of an athlete (PostgreSQL)', () => {
  let prisma: PrismaService;
  const getDailyForm = jest.fn();
  const assertAsCoach = jest.fn();
  let service: MonitoringViewService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    service = new MonitoringViewService(
      prisma,
      { getDailyForm } as unknown as TrainingLoadService,
      new CustomMetricService(prisma, {} as FeatureAccessService),
      { assertAsCoach } as unknown as FeatureAccessService,
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    getDailyForm.mockReset().mockResolvedValue([]);
    assertAsCoach.mockReset().mockResolvedValue(undefined);
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
  });

  const person = async (name: string) => {
    const user = await prisma.user.create({
      data: {
        email: `${name}@example.com`,
        password: 'hash',
        firstName: name,
        lastName: 'Test',
        language: 'EN',
        athlete: { create: {} },
      },
      select: { userId: true, athlete: { select: { athleteId: true } } },
    });
    return { userId: user.userId, athleteId: user.athlete!.athleteId };
  };

  const setUp = async () => {
    const coach = await person('coach');
    const other = await person('other');
    const lea = await person('Lea');
    await prisma.coachAthlete.createMany({
      data: [
        { userId: coach.userId, athleteId: lea.athleteId },
        { userId: other.userId, athleteId: lea.athleteId },
      ],
    });
    // 70 days of HRV around 60 ms, up to today
    await prisma.athleteMetric.createMany({
      data: Array.from({ length: 70 }, (_, index) => ({
        athleteId: lea.athleteId,
        type: 'HRV_LAST_NIGHT_AVG' as const,
        date: new Date(dayOf(index - 69)),
        value: 60 * Math.exp(0.08 * WAVE[index % 4]),
      })),
    });
    for (const [owner, name] of [
      [coach, 'CMJ'],
      [other, 'Grip'],
    ] as const) {
      await prisma.customMetric.create({
        data: {
          coachUserId: owner.userId,
          name,
          unit: 'cm',
          direction: 'UP',
          decimals: 1,
          values: {
            create: {
              athleteId: lea.athleteId,
              date: new Date(dayOf(-3)),
              value: 40,
              enteredByUserId: owner.userId,
            },
          },
        },
      });
    }
    return {
      user: { userId: coach.userId } as AuthUser,
      stranger: { userId: (await person('stranger')).userId } as AuthUser,
      lea,
    };
  };

  it('gives the range’s values with the usual band of each day, and only the coach’s own measures', async () => {
    const { user, lea } = await setUp();
    getDailyForm.mockResolvedValue([
      {
        date: dayOf(-1),
        load: 80,
        ctl: 40,
        atl: 50,
        tsb: -10,
        projected: false,
      },
      { date: dayOf(0), load: 0, ctl: 39, atl: 45, tsb: -6, projected: true },
    ]);
    const view = await service.view(
      user,
      lea.athleteId,
      { from: dayOf(-27), to: dayOf(5) },
      NOW,
    );

    expect(view.today).toBe(dayOf(0));
    expect(view.firstName).toBe('Lea');
    // Days still to come are no data yet
    expect(view.load).toEqual([
      { day: dayOf(-1), load: 80, ctl: 40, atl: 50, tsb: -10 },
    ]);
    const hrv = view.series.find((s) => s.key === 'HRV_LAST_NIGHT_AVG')!;
    expect(hrv.points).toHaveLength(28);
    expect(hrv.points[0].day).toBe(dayOf(-27));
    expect(hrv.band.length).toBeGreaterThan(0);
    for (const point of hrv.band) {
      expect(point.low).toBeLessThan(60);
      expect(point.high).toBeGreaterThan(60);
    }
    expect(
      view.series
        .filter((s) => s.key.startsWith('custom:'))
        .map((s) => s.label),
    ).toEqual(['CMJ']);
  });

  it('answers 404 to a coach who does not follow the athlete, and the lock as it is', async () => {
    const { user, stranger, lea } = await setUp();
    const range = { from: dayOf(-27), to: dayOf(0) };
    await expect(
      service.view(stranger, lea.athleteId, range, NOW),
    ).rejects.toBeInstanceOf(NotFoundException);
    assertAsCoach.mockRejectedValue(new ForbiddenException('FEATURE_LOCKED'));
    await expect(
      service.view(user, lea.athleteId, range, NOW),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
