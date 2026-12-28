import { ConflictException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { EVENT_TYPE, SPORT_TYPE } from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import {
  DELETED_ATHLETE_ID,
  DELETED_USER_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { EventService } from './event.service';

// An ESM package Jest cannot load: Node's own require loads it for the export
jest.mock('@garmin/fitsdk', () =>
  process.getBuiltinModule('module').createRequire(__filename)(
    '@garmin/fitsdk',
  ),
);

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

describe('a race added from another site (PostgreSQL)', () => {
  let prisma: PrismaService;
  let events: EventService;
  const athlete = {
    userId: DELETED_USER_ID,
    email: 'athlete@example.com',
    athlete: { athleteId: DELETED_ATHLETE_ID },
    coachAthletes: [],
  } as unknown as AuthUser;
  const race = {
    type: EVENT_TYPE.COMPETITION,
    name: 'Lake trail',
    sport: SPORT_TYPE.TRAIL_RUNNING,
    description: '',
    startDate: new Date('2027-05-02T07:00:00Z'),
    endDate: new Date('2027-05-02T12:00:00Z'),
    links: [{ label: 'Website', url: 'https://example.com/race' }],
    locationName: 'Annecy',
    source: 'example',
    externalId: 'race-42',
  } as const;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    events = new EventService(
      prisma,
      new CaslAbilityFactory(),
      new EventEmitter2(),
      {} as never,
      {} as never,
      {} as never,
      { getParameters: jest.fn().mockResolvedValue(null) } as never,
      {} as never,
    );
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

  it('keeps its links, place and origin, and finds it by its ref', async () => {
    const created = await events.createEvent(athlete, {
      ...race,
      links: [...race.links],
    });

    expect(created).toMatchObject({
      links: race.links,
      locationName: 'Annecy',
      source: 'example',
      externalId: 'race-42',
    });
    const found = await events.findCompetitionByRef(athlete, {
      source: 'example',
      ref: 'race-42',
    });
    expect(found?.eventId).toBe(created.eventId);
    expect(
      await events.findCompetitionByRef(athlete, {
        source: 'example',
        ref: 'race-43',
      }),
    ).toBeNull();
  });

  it('refuses the same race twice in one calendar, naming the first', async () => {
    const created = await events.createEvent(athlete, { ...race, links: [] });

    await expect(
      events.createEvent(athlete, { ...race, links: [] }),
    ).rejects.toThrow(ConflictException);
    await expect(
      events.createEvent(athlete, { ...race, links: [] }),
    ).rejects.toMatchObject({
      response: { eventId: created.eventId },
    });
    // Another race of the same site is welcome
    await expect(
      events.createEvent(athlete, {
        ...race,
        externalId: 'race-43',
        links: [],
      }),
    ).resolves.toMatchObject({ externalId: 'race-43' });
  });
});
