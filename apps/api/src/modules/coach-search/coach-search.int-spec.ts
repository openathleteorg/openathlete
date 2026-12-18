import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';

import {
  ApiEnvSchemaType,
  CoachSearchRequestDto,
  SPORT_TYPE,
} from '@openathlete/shared';

import { SendEmailEvent } from 'src/events/send-email.event';
import {
  COACH_USER_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { CoachSearchService } from './coach-search.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const request: CoachSearchRequestDto = {
  sport: SPORT_TYPE.TRIATHLON,
  goal: 'A first Ironman',
  language: 'en',
  format: 'IN_PERSON',
  city: 'Lyon',
  budget: 'FROM_100_TO_200',
};

describe('coach search (PostgreSQL)', () => {
  let prisma: PrismaService;
  const emit = jest.fn();
  const capture = jest.fn();
  const serviceWith = (notifyEmail: string | undefined) =>
    new CoachSearchService(
      prisma,
      { get: () => notifyEmail } as unknown as ConfigService<
        ApiEnvSchemaType,
        true
      >,
      { emit } as unknown as EventEmitter2,
      { capture } as never,
    );

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    emit.mockReset();
    capture.mockReset();
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
    for (const sql of accountFixtureSql) await prisma.$executeRawUnsafe(sql);
  });

  it('keeps one request per athlete, the last one sent', async () => {
    const service = serviceWith('team@example.org');
    expect(await service.get(COACH_USER_ID)).toBeNull();

    await service.submit(COACH_USER_ID, request);
    const saved = await service.submit(COACH_USER_ID, {
      ...request,
      city: null,
      format: 'REMOTE',
    });

    expect(saved).toMatchObject({ format: 'REMOTE', city: null });
    expect(await service.get(COACH_USER_ID)).toEqual(saved);
    expect(
      await prisma.coachSearchRequest.count({
        where: { userId: COACH_USER_ID },
      }),
    ).toBe(1);
  });

  it('emails the team with how to answer, and tracks no personal data', async () => {
    await serviceWith('team@example.org').submit(COACH_USER_ID, request);

    const event = emit.mock
      .calls[0][1] as SendEmailEvent<'coach-search-request'>;
    expect(event.payload).toMatchObject({
      type: 'coach-search-request',
      to: 'team@example.org',
      replyTo: 'coach@example.com',
      params: {
        email: 'coach@example.com',
        goal: 'A first Ironman',
        coachLanguage: 'en',
        city: 'Lyon',
      },
    });
    expect(capture).toHaveBeenCalledWith(
      COACH_USER_ID,
      'coach_search_submitted',
      { sport: SPORT_TYPE.TRIATHLON, language: 'en' },
    );
  });

  it('saves nothing and sends nothing without COACH_SEARCH_NOTIFY_EMAIL', async () => {
    await expect(
      serviceWith(undefined).submit(COACH_USER_ID, request),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(
      await prisma.coachSearchRequest.count({
        where: { userId: COACH_USER_ID },
      }),
    ).toBe(0);
    expect(emit).not.toHaveBeenCalled();
  });
});
