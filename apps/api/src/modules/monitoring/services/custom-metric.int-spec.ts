import { ForbiddenException } from '@nestjs/common';

import { Feature } from '@openathlete/shared';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';

import { CustomMetricService } from './custom-metric.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

describe('custom measures (PostgreSQL)', () => {
  let prisma: PrismaService;
  let unlocked = true;
  const features = {
    assertAsCoach: jest.fn((_userId: number, feature: Feature) =>
      unlocked
        ? Promise.resolve()
        : Promise.reject(new ForbiddenException(`FEATURE_LOCKED ${feature}`)),
    ),
  } as unknown as FeatureAccessService;
  let service: CustomMetricService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    service = new CustomMetricService(prisma, features);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    unlocked = true;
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
    const lea = await person('lea');
    const stranger = await person('stranger');
    await prisma.coachAthlete.create({
      data: { userId: coach.userId, athleteId: lea.athleteId },
    });
    const cmj = await service.create(coach.userId, {
      name: 'CMJ',
      unit: 'cm',
      direction: 'UP',
      decimals: 1,
      athleteCanLog: false,
      template: 'cmj',
    });
    return { coach, other, lea, stranger, cmj };
  };

  it('locks creating and changing a measure, never archiving it', async () => {
    const { coach, cmj } = await setUp();
    unlocked = false;
    await expect(
      service.create(coach.userId, {
        name: 'Grip',
        unit: 'kg',
        direction: 'UP',
        decimals: 1,
        athleteCanLog: false,
      }),
    ).rejects.toThrow('FEATURE_LOCKED');
    await expect(
      service.update(coach.userId, cmj.customMetricId, { name: 'Jump' }),
    ).rejects.toThrow('FEATURE_LOCKED');
    await service.update(coach.userId, cmj.customMetricId, { archived: true });
    const [listed] = await service.list(coach.userId);
    expect(listed).toMatchObject({ name: 'CMJ', archived: true });
  });

  it('keeps a measure and its values to its coach and their athletes', async () => {
    const { coach, other, lea, stranger, cmj } = await setUp();
    const value = { date: '2026-10-01', value: 41.5 };
    await service.saveValue(
      coach.userId,
      cmj.customMetricId,
      lea.athleteId,
      value,
    );
    // Saved twice the same day: one value, the latest
    await service.saveValue(coach.userId, cmj.customMetricId, lea.athleteId, {
      ...value,
      value: 42,
    });
    await expect(
      service.saveValue(other.userId, cmj.customMetricId, lea.athleteId, value),
    ).rejects.toThrow('Not Found');
    await expect(
      service.saveValue(
        coach.userId,
        cmj.customMetricId,
        stranger.athleteId,
        value,
      ),
    ).rejects.toThrow('Not Found');
    await expect(
      service.remove(other.userId, cmj.customMetricId),
    ).rejects.toThrow('Not Found');

    expect(
      (await service.latestFor(coach.userId, [lea.athleteId])).get(
        lea.athleteId,
      ),
    ).toEqual({
      [`custom:${cmj.customMetricId}`]: { value: 42, date: '2026-10-01' },
    });
    expect((await service.list(coach.userId))[0].valueCount).toBe(1);
    expect(await service.forAthlete(lea.athleteId)).toEqual([
      expect.objectContaining({
        name: 'CMJ',
        coachName: 'coach Test',
        values: [{ date: '2026-10-01', value: 42 }],
      }),
    ]);
    expect(await service.forAthlete(stranger.athleteId)).toEqual([]);

    await service.remove(coach.userId, cmj.customMetricId);
    expect(await prisma.customMetricValue.count()).toBe(0);
  });

  it('lets the athlete log only what their coach opened to them', async () => {
    const { coach, lea, stranger, cmj } = await setUp();
    const value = { date: '2026-10-02', value: 40 };
    await expect(
      service.saveOwnValue(
        lea.userId,
        lea.athleteId,
        cmj.customMetricId,
        value,
      ),
    ).rejects.toThrow('Not Found');

    await service.update(coach.userId, cmj.customMetricId, {
      athleteCanLog: true,
    });
    await service.saveOwnValue(
      lea.userId,
      lea.athleteId,
      cmj.customMetricId,
      value,
    );
    await expect(
      service.saveOwnValue(
        stranger.userId,
        stranger.athleteId,
        cmj.customMetricId,
        value,
      ),
    ).rejects.toThrow('Not Found');
    expect(
      await prisma.customMetricValue.findFirstOrThrow({
        select: { value: true, enteredByUserId: true },
      }),
    ).toEqual({ value: 40, enteredByUserId: lea.userId });

    await service.update(coach.userId, cmj.customMetricId, { archived: true });
    await expect(
      service.deleteOwnValue(lea.athleteId, cmj.customMetricId, value.date),
    ).rejects.toThrow('Not Found');
  });
});
