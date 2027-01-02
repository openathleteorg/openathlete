import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';

import {
  AI_ACCESS_REQUEST_TOO_SOON,
  ApiEnvSchemaType,
} from '@openathlete/shared';

import {
  COACH_USER_ID,
  DELETED_ATHLETE_ID,
  DELETED_USER_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { CoachAiAccessService } from './coach-ai-access.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const DEMO_ATHLETE_ID = 2009;
const OTHER_COACH_ID = 1003;
const NOW = new Date('2027-01-10T10:00:00Z');
const daysLater = (days: number) =>
  new Date(NOW.getTime() + days * 24 * 3_600_000);

describe("A coach's requests to allow their AI assistant (PostgreSQL)", () => {
  let prisma: PrismaService;
  let service: CoachAiAccessService;
  const emit = jest.fn();
  const pair = { athleteId: DELETED_ATHLETE_ID, coachUserId: COACH_USER_ID };
  const ask = (now = NOW, coachUserId = COACH_USER_ID) =>
    service.ask(coachUserId, DELETED_ATHLETE_ID, now);

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    service = new CoachAiAccessService(
      prisma,
      {
        get: () => 'https://app.example/',
      } as unknown as ConfigService<ApiEnvSchemaType, true>,
      { emit } as unknown as EventEmitter2,
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    emit.mockReset();
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
    for (const sql of accountFixtureSql) await prisma.$executeRawUnsafe(sql);
    await prisma.mcpCoachAccess.deleteMany({ where: pair });
  });

  it('emails the athlete once, with a link to their coaches', async () => {
    await expect(ask()).resolves.toEqual({ askedAt: NOW.toISOString() });

    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0][1]).toMatchObject({
      payload: {
        type: 'ai-access-request',
        to: 'athlete@example.com',
        params: {
          coachName: 'Co Ach',
          url: 'https://app.example/dashboard/settings?tab=coaches',
        },
      },
    });
    // Asking gives no access
    expect(await prisma.mcpCoachAccess.count({ where: pair })).toBe(0);
    await expect(service.list(COACH_USER_ID)).resolves.toEqual([
      {
        athleteId: DELETED_ATHLETE_ID,
        firstName: 'Ath',
        lastName: 'Lete',
        allowed: false,
        askedAt: NOW,
      },
    ]);
  });

  it('asks again after three days only', async () => {
    await ask();
    await expect(ask(daysLater(2.9))).rejects.toMatchObject({
      status: 429,
      response: { code: AI_ACCESS_REQUEST_TOO_SOON },
    });
    await ask(daysLater(3));
    expect(emit).toHaveBeenCalledTimes(2);
  });

  it('sends one email for a double click', async () => {
    const results = await Promise.allSettled([ask(), ask()]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('lets another coach of the athlete ask for their own', async () => {
    await prisma.user.create({
      data: {
        userId: OTHER_COACH_ID,
        email: 'other-coach@example.com',
        password: 'x',
        firstName: 'Other',
        lastName: 'Coach',
        coachAthletes: { create: { athleteId: DELETED_ATHLETE_ID } },
      },
    });
    await ask();
    await ask(NOW, OTHER_COACH_ID);
    expect(emit).toHaveBeenCalledTimes(2);
  });

  it('sends nothing to an athlete who allowed it', async () => {
    await prisma.mcpCoachAccess.create({ data: pair });
    await expect(ask()).rejects.toMatchObject({ status: 400 });
    await expect(service.list(COACH_USER_ID)).resolves.toMatchObject([
      { allowed: true, askedAt: null },
    ]);
    expect(emit).not.toHaveBeenCalled();
  });

  it('leaves out the demo athlete, and athletes of others', async () => {
    await expect(
      service.ask(DELETED_USER_ID, DEMO_ATHLETE_ID),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.ask(COACH_USER_ID, DEMO_ATHLETE_ID),
    ).rejects.toMatchObject({ status: 404 });
    const listed = await service.list(DELETED_USER_ID);
    expect(listed.map(({ athleteId }) => athleteId)).not.toContain(
      DEMO_ATHLETE_ID,
    );
    expect(emit).not.toHaveBeenCalled();
  });
});
