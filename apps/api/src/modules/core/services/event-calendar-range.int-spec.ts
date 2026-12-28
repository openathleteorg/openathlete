import { EventEmitter2 } from '@nestjs/event-emitter';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { accountFixtureSql } from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { EventService } from './event.service';

// An ESM package Jest cannot load, pulled in by the FIT import; unused here
jest.mock('@garmin/fitsdk', () => ({}));

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

// The fixture: user 1001 owns athlete 2001 and coaches athlete 2002, owned
// by user 1002. Sessions here are in 2030, clear of the fixture's events.
describe('EventService.getMyEvents range (PostgreSQL)', () => {
  let prisma: PrismaService;
  let events: EventService;
  const user = (): AuthUser =>
    ({
      userId: 1001,
      email: 'athlete@example.com',
      athlete: { athleteId: 2001 },
      coachAthletes: [{ athleteId: 2002 }],
    }) as unknown as AuthUser;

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

  const session = (
    name: string,
    athleteId: number | null,
    start: string,
    end: string,
  ) =>
    prisma.event.create({
      data: {
        name,
        type: 'NOTE',
        startDate: new Date(start),
        endDate: new Date(end),
        athleteId,
      },
    });

  const range = [
    new Date('2030-03-01T00:00:00Z'),
    new Date('2030-03-31T23:59:59Z'),
  ] as const;

  it("returns the athlete's sessions that start, end or span the range", async () => {
    await session(
      'inside',
      2001,
      '2030-03-10T08:00:00Z',
      '2030-03-10T09:00:00Z',
    );
    await session(
      'ends in it',
      2001,
      '2030-02-25T08:00:00Z',
      '2030-03-02T09:00:00Z',
    );
    await session(
      'spans it',
      2001,
      '2030-02-01T00:00:00Z',
      '2030-04-30T00:00:00Z',
    );
    await session(
      'before',
      2001,
      '2030-02-10T08:00:00Z',
      '2030-02-10T09:00:00Z',
    );
    await session(
      'after',
      2001,
      '2030-04-10T08:00:00Z',
      '2030-04-10T09:00:00Z',
    );
    await session(
      'coached',
      2002,
      '2030-03-12T08:00:00Z',
      '2030-03-12T09:00:00Z',
    );
    const template = await session(
      'template',
      null,
      '2030-03-15T08:00:00Z',
      '2030-03-15T09:00:00Z',
    );
    await prisma.eventTemplate.create({
      data: { eventId: template.eventId, userId: 1001 },
    });

    const own = await events.getMyEvents(user(), false, undefined, ...range);
    expect(own.map((e) => e.name).sort()).toEqual([
      'ends in it',
      'inside',
      'spans it',
    ]);

    const coached = await events.getMyEvents(user(), true, 2002, ...range);
    expect(coached.map((e) => e.name)).toEqual(['coached']);
    const compactCoached = await events.getMyEvents(
      user(),
      true,
      2002,
      ...range,
      true,
    );
    expect(compactCoached.map((e) => e.name)).toEqual(['coached']);
  });

  it('omits only records and segments from calendar activity summaries', async () => {
    const dates = [new Date('2026-01-01'), new Date('2026-01-31')] as const;
    const full = await events.getMyEvents(user(), false, undefined, ...dates);
    const compact = await events.getMyEvents(
      user(),
      false,
      undefined,
      ...dates,
      true,
    );
    expect(full.find((event) => event.eventId === 3002)).toMatchObject({
      records: expect.arrayContaining([
        expect.objectContaining({ type: 'SPEED' }),
      ]),
      segments: expect.arrayContaining([
        expect.objectContaining({ segmentType: 'LAP' }),
      ]),
      trainingLoad: 80,
    });
    const withoutDetails = full.map((event) => {
      const {
        records: _records,
        segments: _segments,
        ...summary
      } = event as typeof event & { records?: unknown; segments?: unknown };
      void _records;
      void _segments;
      return summary;
    });
    expect(compact.sort((a, b) => a.eventId - b.eventId)).toEqual(
      withoutDetails.sort((a, b) => a.eventId - b.eventId),
    );
    const coached = await events.getMyEvents(
      user(),
      true,
      2002,
      ...dates,
      true,
    );
    expect(coached.every((event) => event.athleteId === 2002)).toBe(true);
  });

  it('returns nothing to a user who is no athlete and coaches no one', async () => {
    await session(
      'inside',
      2001,
      '2030-03-10T08:00:00Z',
      '2030-03-10T09:00:00Z',
    );
    const stranger = {
      userId: 1001,
      athlete: null,
      coachAthletes: [],
    } as unknown as AuthUser;

    await expect(
      events.getMyEvents(stranger, true, undefined, ...range),
    ).resolves.toEqual([]);
  });
});
