import { ForbiddenException } from '@nestjs/common';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';

import { BulkMeasuresService } from './bulk-measures.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const DATE = '2026-12-07';
const DAY = new Date(`${DATE}T00:00:00.000Z`);
const NOW = new Date('2026-12-07T18:00:00.000Z');

describe('bulk entry of measurements (PostgreSQL)', () => {
  let prisma: PrismaService;
  let unlocked = true;
  let service: BulkMeasuresService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    service = new BulkMeasuresService(prisma, new CaslAbilityFactory(), {
      assertAsCoach: () =>
        unlocked
          ? Promise.resolve()
          : Promise.reject(new ForbiddenException('FEATURE_LOCKED')),
    } as unknown as FeatureAccessService);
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

  /** A coach of Lea and Tom; Zoe is someone else's athlete */
  const setUp = async () => {
    const coach = await person('coach');
    const other = await person('other');
    const [lea, tom, zoe] = await Promise.all(
      ['lea', 'tom', 'zoe'].map(person),
    );
    await prisma.coachAthlete.createMany({
      data: [
        { userId: coach.userId, athleteId: lea.athleteId },
        { userId: coach.userId, athleteId: tom.athleteId },
        { userId: other.userId, athleteId: zoe.athleteId },
      ],
    });
    const user = {
      userId: coach.userId,
      coachAthletes: [
        { athleteId: lea.athleteId },
        { athleteId: tom.athleteId },
      ],
    } as AuthUser;
    const cmj = await prisma.customMetric.create({
      data: { coachUserId: coach.userId, name: 'CMJ', direction: 'UP' },
    });
    const otherCmj = await prisma.customMetric.create({
      data: { coachUserId: other.userId, name: 'CMJ' },
    });
    // Lea's watch weighed her that morning; Tom typed his weight himself
    await prisma.athleteMetric.createMany({
      data: [
        {
          athleteId: lea.athleteId,
          type: 'WEIGHT',
          date: DAY,
          value: 58,
          source: 'GARMIN',
        },
        { athleteId: tom.athleteId, type: 'WEIGHT', date: DAY, value: 72 },
      ],
    });
    return { user, coach, lea, tom, zoe, cmj, otherCmj };
  };

  const weightOf = (athleteId: number) =>
    prisma.athleteMetric.findUnique({
      where: { athleteId_type_date: { athleteId, type: 'WEIGHT', date: DAY } },
      select: { value: true, source: true },
    });

  it('checks every cell, writes the others, and says what each became', async () => {
    const { user, lea, tom, zoe, cmj, otherCmj } = await setUp();
    const result = await service.save(
      user,
      {
        date: DATE,
        overwriteDevice: false,
        cells: [
          { athleteId: lea.athleteId, key: 'WEIGHT', value: 57.5 },
          { athleteId: tom.athleteId, key: 'WEIGHT', value: 72 },
          { athleteId: tom.athleteId, key: 'HR_REST', value: 48 },
          { athleteId: zoe.athleteId, key: 'WEIGHT', value: 60 },
          {
            athleteId: tom.athleteId,
            key: `custom:${cmj.customMetricId}`,
            value: 41.5,
          },
          {
            athleteId: tom.athleteId,
            key: `custom:${otherCmj.customMetricId}`,
            value: 39,
          },
        ],
      },
      NOW,
    );
    expect(result.batchId).toEqual(expect.any(Number));
    expect(result.cells.map((cell) => cell.status)).toEqual([
      'device',
      'unchanged',
      'saved',
      'forbidden',
      'saved',
      'forbidden',
    ]);
    expect(await weightOf(lea.athleteId)).toEqual({
      value: 58,
      source: 'GARMIN',
    });
    expect(await weightOf(zoe.athleteId)).toBeNull();
    expect(
      await prisma.customMetricValue.findMany({
        select: { value: true, enteredByUserId: true },
      }),
    ).toEqual([{ value: 41.5, enteredByUserId: user.userId }]);

    // Confirmed: the typed value replaces the watch's, and is no longer its
    await service.save(
      user,
      {
        date: DATE,
        overwriteDevice: true,
        cells: [{ athleteId: lea.athleteId, key: 'WEIGHT', value: 57.5 }],
      },
      NOW,
    );
    expect(await weightOf(lea.athleteId)).toEqual({
      value: 57.5,
      source: null,
    });
  });

  it('undoes an entry once, putting back what it replaced', async () => {
    const { user, lea, tom, cmj } = await setUp();
    const { batchId } = await service.save(
      user,
      {
        date: DATE,
        overwriteDevice: true,
        cells: [
          { athleteId: lea.athleteId, key: 'WEIGHT', value: 57.5 },
          { athleteId: tom.athleteId, key: 'WEIGHT', value: 73 },
          {
            athleteId: tom.athleteId,
            key: `custom:${cmj.customMetricId}`,
            value: 41.5,
          },
        ],
      },
      NOW,
    );
    // Tom corrects his weight himself before the undo: his value stays
    await prisma.athleteMetric.update({
      where: {
        athleteId_type_date: {
          athleteId: tom.athleteId,
          type: 'WEIGHT',
          date: DAY,
        },
      },
      data: { value: 73.4 },
    });

    const later = new Date(NOW.getTime() + 60_000);
    const [first, second] = await Promise.all([
      service.undo(user.userId, batchId!, later),
      service.undo(user.userId, batchId!, later),
    ]);
    expect(first.restored + second.restored).toBe(2);
    expect(await weightOf(lea.athleteId)).toEqual({
      value: 58,
      source: 'GARMIN',
    });
    expect(await weightOf(tom.athleteId)).toEqual({
      value: 73.4,
      source: null,
    });
    expect(await prisma.customMetricValue.count()).toBe(0);
    expect(await service.undo(user.userId, batchId!, later)).toEqual({
      restored: 0,
    });

    await expect(
      service.undo(user.userId + 99, batchId!, later),
    ).rejects.toThrow('Not Found');
  });

  it('refuses an undo too late, and keeps entries only a day', async () => {
    const { user, tom } = await setUp();
    const save = (at: Date, value: number) =>
      service.save(
        user,
        {
          date: DATE,
          overwriteDevice: false,
          cells: [{ athleteId: tom.athleteId, key: 'HR_REST', value }],
        },
        at,
      );
    const { batchId } = await save(NOW, 48);
    await expect(
      service.undo(
        user.userId,
        batchId!,
        new Date(NOW.getTime() + 11 * 60_000),
      ),
    ).rejects.toThrow('UNDO_EXPIRED');
    await save(new Date(NOW.getTime() + 25 * 3600_000), 49);
    expect(await prisma.metricBatch.count()).toBe(1);
  });

  it('is the coach tool, and reads the latest values first', async () => {
    const { user, lea, tom, zoe } = await setUp();
    unlocked = false;
    await expect(
      service.save(
        user,
        {
          date: DATE,
          overwriteDevice: false,
          cells: [{ athleteId: tom.athleteId, key: 'HR_REST', value: 48 }],
        },
        NOW,
      ),
    ).rejects.toThrow('FEATURE_LOCKED');

    expect(await service.latest(user.userId, ['WEIGHT'])).toEqual({
      [lea.athleteId]: { WEIGHT: { value: 58, date: DATE } },
      [tom.athleteId]: { WEIGHT: { value: 72, date: DATE } },
    });
    expect(
      Object.keys(await service.latest(user.userId, ['WEIGHT'])),
    ).not.toContain(String(zoe.athleteId));
  });
});
