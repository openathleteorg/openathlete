import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { ApiEnvSchemaType } from '@openathlete/shared';

import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import {
  COACH_ATHLETE_ID,
  COACH_USER_ID,
  DELETED_ATHLETE_ID,
  DELETED_USER_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { CalendarFeedService } from './calendar-feed.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const DAY = 24 * 3600 * 1000;

/** Long iCal lines are folded on their way out */
const unfold = (feed: string) => feed.replace(/\r\n /g, '');

const userOf = (userId: number, athleteId: number | null) =>
  ({
    userId,
    email: `${userId}@example.com`,
    athlete: athleteId ? { athleteId } : null,
    coachAthletes: [],
  }) as unknown as AuthUser;

describe('calendar feed (PostgreSQL)', () => {
  let prisma: PrismaService;
  let feeds: CalendarFeedService;
  const athlete = userOf(DELETED_USER_ID, DELETED_ATHLETE_ID);
  const otherAthlete = userOf(COACH_USER_ID, COACH_ATHLETE_ID);

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    feeds = new CalendarFeedService(prisma, {
      get: () => 'https://app.example',
    } as unknown as ConfigService<ApiEnvSchemaType, true>);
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

  const plan = (athleteId: number, name: string, daysFromNow: number) => {
    const startDate = new Date(Date.now() + daysFromNow * DAY);
    return prisma.event.create({
      data: {
        name,
        type: 'TRAINING',
        startDate,
        endDate: new Date(startDate.getTime() + 3600_000),
        athleteId,
        training: { create: { sport: 'RUNNING' } },
      },
    });
  };

  it('keeps the same token until it is regenerated', async () => {
    const token = await feeds.getOrCreateToken(athlete);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await feeds.getOrCreateToken(athlete)).toBe(token);
    expect(await feeds.getOrCreateToken(otherAthlete)).not.toBe(token);
  });

  it('leaves the token out of every athlete row, alone or included', async () => {
    await feeds.getOrCreateToken(athlete);
    const row = await prisma.athlete.findUniqueOrThrow({
      where: { athleteId: DELETED_ATHLETE_ID },
    });
    const user = await prisma.user.findUniqueOrThrow({
      where: { userId: DELETED_USER_ID },
      include: { athlete: true },
    });
    expect(row).not.toHaveProperty('calendarFeedToken');
    expect(user.athlete).not.toHaveProperty('calendarFeedToken');
  });

  it('agrees on one token when two first requests race', async () => {
    const [first, second] = await Promise.all([
      feeds.getOrCreateToken(athlete),
      feeds.getOrCreateToken(athlete),
    ]);
    expect(second).toBe(first);
  });

  it("serves the athlete's own plan around today, with stable ids", async () => {
    const next = await plan(DELETED_ATHLETE_ID, 'Tempo next week', 7);
    await plan(DELETED_ATHLETE_ID, 'Two years ago', -730);
    await plan(COACH_ATHLETE_ID, 'Not mine', 7);
    const token = await feeds.getOrCreateToken(athlete);

    const feed = await feeds.renderFeed(token);

    expect(feed).toContain('BEGIN:VCALENDAR');
    expect(feed).toContain('SUMMARY:Tempo next week');
    expect(feed).toContain(`UID:openathlete-event-${next.eventId}`);
    expect(feed).not.toContain('Two years ago');
    expect(feed).not.toContain('Not mine');
    // Activities never show
    expect(feed).not.toContain('SUMMARY:Run');
  });

  it('gives a session its details and link', async () => {
    await prisma.user.update({
      where: { userId: DELETED_USER_ID },
      data: { language: 'EN' },
    });
    await prisma.athleteMetric.createMany({
      data: [
        {
          athleteId: DELETED_ATHLETE_ID,
          type: 'VMA',
          value: 12,
          date: new Date('2026-01-01'),
        },
        {
          athleteId: DELETED_ATHLETE_ID,
          type: 'VMA',
          value: 18,
          date: new Date('2026-06-01'),
        },
      ],
    });
    const session = await plan(DELETED_ATHLETE_ID, 'Tempo', 3);
    await prisma.eventTraining.update({
      where: { eventId: session.eventId },
      data: {
        description: 'Easy, then fast',
        goalDistance: 10000,
        workout: {
          create: {
            steps: {
              create: {
                orderIndex: 0,
                stepType: 'STEADY',
                durationType: 'TIME',
                durationValue: 600,
                targets: {
                  create: {
                    targetType: 'PACE',
                    targetValue: 1,
                    metricType: 'VMA',
                  },
                },
              },
            },
          },
        },
      },
    });

    const feed = unfold(
      await feeds.renderFeed(await feeds.getOrCreateToken(athlete)),
    );

    expect(feed).toContain(
      'DESCRIPTION:Sport: Running\\nDistance: 10 km\\n\\nEasy\\, then fast\\n\\nWorkout:\\n- Steady · 10 min · 3:20 min/km',
    );
    expect(feed).toContain('CATEGORIES:Session,Running');
    expect(feed).toContain(
      `URL;VALUE=URI:https://app.example/dashboard/calendar?event=${session.eventId}`,
    );
  });

  it("puts an event on the athlete's day, not UTC's", async () => {
    await prisma.user.update({
      where: { userId: DELETED_USER_ID },
      data: { timeZone: 'Asia/Tokyo' },
    });
    // Tomorrow 23:30 UTC is the morning of the day after, in Tokyo
    const startDate = new Date(Date.now() + DAY);
    startDate.setUTCHours(23, 30, 0, 0);
    await prisma.event.create({
      data: {
        name: 'Ski trip',
        type: 'NOTE',
        startDate,
        endDate: new Date(startDate.getTime() + 3600_000),
        athleteId: DELETED_ATHLETE_ID,
        note: { create: { description: 'Rest' } },
      },
    });

    const feed = await feeds.renderFeed(await feeds.getOrCreateToken(athlete));

    const day = (offset: number) =>
      new Date(startDate.getTime() + offset * DAY)
        .toISOString()
        .slice(0, 10)
        .replaceAll('-', '');
    expect(feed).toContain(`DTSTART;VALUE=DATE:${day(1)}`);
    expect(feed).toContain(`DTEND;VALUE=DATE:${day(2)}`);
  });

  it('puts a session at the hour it was planned for, and for its duration', async () => {
    await prisma.user.update({
      where: { userId: DELETED_USER_ID },
      data: { timeZone: 'Europe/Paris' },
    });
    const at = (utcHour: number, minutes: number) => {
      const date = new Date(Date.now() + 3 * DAY);
      // In January and July alike, neither is an hour given by default
      date.setUTCHours(utcHour, minutes, 0, 0);
      return date;
    };
    const planned = async (startDate: Date, goalDuration: number | null) =>
      prisma.event.create({
        data: {
          name: 'Evening run',
          type: 'TRAINING',
          startDate,
          endDate: new Date(startDate.getTime() + 3600_000),
          athleteId: DELETED_ATHLETE_ID,
          training: { create: { sport: 'RUNNING', goalDuration } },
        },
      });
    await planned(at(16, 30), 5400);
    const stamp = (date: Date) => date.toISOString().replace(/[-:]|\.000/g, '');

    const feed = await feeds.renderFeed(await feeds.getOrCreateToken(athlete));

    expect(feed).toContain(`DTSTART:${stamp(at(16, 30))}`);
    expect(feed).toContain(`DTEND:${stamp(at(18, 0))}`);
  });

  it('keeps a session without a chosen hour on its whole day', async () => {
    await prisma.user.update({
      where: { userId: DELETED_USER_ID },
      data: { timeZone: 'UTC' },
    });
    const noon = new Date(Date.now() + 3 * DAY);
    noon.setUTCHours(12, 0, 0, 0);
    await prisma.event.create({
      data: {
        name: 'Midday default',
        type: 'TRAINING',
        startDate: noon,
        endDate: new Date(noon.getTime() + 3600_000),
        athleteId: DELETED_ATHLETE_ID,
        training: { create: { sport: 'RUNNING', goalDuration: 3600 } },
      },
    });

    const feed = await feeds.renderFeed(await feeds.getOrCreateToken(athlete));

    expect(feed).toContain(
      `DTSTART;VALUE=DATE:${noon.toISOString().slice(0, 10).replaceAll('-', '')}`,
    );
  });

  it('revokes the previous URL when the token is regenerated', async () => {
    const old = await feeds.getOrCreateToken(athlete);
    const fresh = await feeds.regenerateToken(athlete);

    expect(fresh).not.toBe(old);
    await expect(feeds.renderFeed(old)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(feeds.renderFeed(fresh)).resolves.toContain('VCALENDAR');
  });

  it('refuses unknown, malformed and former Argon2 secrets', async () => {
    const formerSecret = Buffer.from(
      '$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA',
    ).toString('base64');
    for (const token of [
      undefined,
      '',
      formerSecret,
      'a'.repeat(43), // well formed, but nobody's
    ]) {
      await expect(feeds.renderFeed(token)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    }
  });

  it('needs an athlete profile', async () => {
    await expect(
      feeds.getOrCreateToken(userOf(COACH_USER_ID, null)),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
