import { ConfigService } from '@nestjs/config';

import { ApiEnvSchemaType } from '@openathlete/shared';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  EmailTransportService,
  OutgoingEmail,
} from '../services/email-transport.service';
import { RecordNotificationService } from './record-notification.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// A Wednesday
const NOW = new Date('2026-12-16T18:00:00Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);

describe('record notification (PostgreSQL)', () => {
  let prisma: PrismaService;
  let sent: OutgoingEmail[];
  let failNext: boolean;
  let env: Partial<ApiEnvSchemaType>;
  let enabled: boolean;
  let service: RecordNotificationService;
  let seq = 0;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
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
    sent = [];
    failNext = false;
    enabled = true;
    env = {
      EMAIL_SIGNATURE: 'Tristan',
      APP_URL: 'https://app.example',
      API_PUBLIC_URL: 'https://api.example',
      JWT_SECRET_KEY: 'secret',
    };
    service = new RecordNotificationService(
      prisma,
      {
        isEnabled: () => enabled,
        send: async (email: OutgoingEmail) => {
          if (failNext) {
            failNext = false;
            throw new Error('The provider is down');
          }
          sent.push(email);
          return true;
        },
      } as unknown as EmailTransportService,
      {
        get: (key: keyof ApiEnvSchemaType) => env[key],
      } as unknown as ConfigService<ApiEnvSchemaType, true>,
    );
  });

  const athlete = async (user: Record<string, unknown> = {}) => {
    const created = await prisma.user.create({
      data: {
        email: `runner-${++seq}@example.com`,
        password: 'x',
        firstName: 'Ana',
        lastName: 'Lopez',
        language: 'EN',
        createdAt: ago(60 * DAY),
        athlete: { create: {} },
        ...user,
      },
      include: { athlete: true },
    });
    return { userId: created.userId, athleteId: created.athlete!.athleteId };
  };

  /** An activity and its efforts: [metres or seconds, value] */
  const activity = async (
    athleteId: number,
    startDate: Date,
    efforts: [number, number][],
    sport: 'RUNNING' | 'CYCLING' = 'RUNNING',
  ) => {
    const event = await prisma.event.create({
      data: {
        name: 'Session',
        type: 'ACTIVITY',
        startDate,
        endDate: new Date(startDate.getTime() + HOUR),
        athleteId,
        activity: {
          create: {
            distance: 10_000,
            elevationGain: 0,
            movingTime: 3600,
            averageSpeed: 3,
            maxSpeed: 4,
            externalId: `activity-${++seq}`,
            sport,
            provider: 'STRAVA',
          },
        },
      },
      select: {
        eventId: true,
        activity: { select: { eventActivityId: true } },
      },
    });
    const eventActivityId = event.activity!.eventActivityId;
    await prisma.record.createMany({
      data: efforts.map(([length, value]) => ({
        athleteId,
        eventActivityId,
        date: startDate,
        value,
        ...(sport === 'RUNNING'
          ? { type: 'SPEED' as const, distance: length }
          : { type: 'POWER' as const, duration: length }),
      })),
    });
    return { eventId: event.eventId, eventActivityId };
  };

  /** Five earlier 5 km and 1 km efforts, the best in 25:00 and 4:30 */
  const history = async (athleteId: number, count = 5) => {
    for (let i = 0; i < count; i++) {
      await activity(athleteId, ago((20 + i) * DAY), [
        [5000, 1500 + i * 10],
        [1000, 270 + i],
      ]);
    }
  };

  it('tells the longest record of a session that beats five earlier efforts', async () => {
    const { athleteId } = await athlete();
    await history(athleteId);
    const run = await activity(athleteId, ago(2 * HOUR), [
      [5000, 1450],
      [1000, 262],
      // A first effort over 10 km: nothing stood before it
      [10000, 3100],
    ]);

    expect(await service.newsOf(run.eventActivityId, NOW)).toEqual({
      athleteId,
      eventId: run.eventId,
      record: {
        family: 'RUN',
        type: 'SPEED',
        distance: 5000,
        duration: null,
        value: 1450,
        previous: 1500,
      },
    });
  });

  it('tells a ride its power record, and counts rides only', async () => {
    const { athleteId } = await athlete();
    for (let i = 0; i < 5; i++) {
      await activity(
        athleteId,
        ago((10 + i) * DAY),
        [[1200, 240 + i]],
        'CYCLING',
      );
    }
    const ride = await activity(athleteId, ago(HOUR), [[1200, 262]], 'CYCLING');
    expect(
      (await service.newsOf(ride.eventActivityId, NOW))?.record,
    ).toMatchObject({
      family: 'RIDE',
      type: 'POWER',
      duration: 1200,
      value: 262,
      previous: 244,
    });
  });

  it.each([
    ['fewer than five earlier efforts', 4, 2 * HOUR, [[5000, 1450]]],
    ['a session older than a week', 5, 8 * DAY, [[5000, 1450]]],
    ['a time that beats nothing', 5, 2 * HOUR, [[5000, 1500.3]]],
    ['a length too short to tell', 5, 2 * HOUR, [[400, 60]]],
  ] as const)('says nothing with %s', async (_, earlier, age, efforts) => {
    const { athleteId } = await athlete();
    await history(athleteId, earlier);
    // Earlier 400 m efforts too, so only its length rules it out
    for (let i = 0; i < 5; i++) {
      await activity(athleteId, ago((40 + i) * DAY), [[400, 80]]);
    }
    const run = await activity(
      athleteId,
      ago(age),
      efforts.map(([length, value]) => [length, value]),
    );
    expect(await service.newsOf(run.eventActivityId, NOW)).toBeNull();
  });

  it('says nothing of a best a later session already beat', async () => {
    const { athleteId } = await athlete();
    await history(athleteId);
    const earlier = await activity(athleteId, ago(3 * DAY), [[5000, 1450]]);
    await activity(athleteId, ago(DAY), [[5000, 1440]]);
    expect(await service.newsOf(earlier.eventActivityId, NOW)).toBeNull();
  });

  describe('the email', () => {
    const news = async (user: Record<string, unknown> = {}) => {
      const who = await athlete(user);
      await history(who.athleteId);
      const run = await activity(who.athleteId, ago(2 * HOUR), [[5000, 1450]]);
      return {
        ...who,
        ...run,
        news: (await service.newsOf(run.eventActivityId, NOW))!,
      };
    };

    it('goes once a week, with the session and a one-click way out', async () => {
      const { userId, eventId, athleteId, news: first } = await news();
      expect(await service.sendEmail(first, NOW)).toBe(true);
      expect(sent).toHaveLength(1);
      const [email] = sent;
      expect(email.subject).toBe('New record: 5 km – 24:10');
      expect(email.kind).toBe('record');
      expect(email.senderName).toBe('Tristan · OpenAthlete');
      expect(email.text).toContain(
        `https://app.example/dashboard/activity/${eventId}?utm_source=openathlete&utm_medium=email&utm_campaign=record`,
      );
      expect(email.headers).toEqual({
        'List-Unsubscribe': expect.stringMatching(
          new RegExp(
            `^<https://api\\.example/emails/unsubscribe\\?token=${userId}\\.recap\\.[\\w-]+>$`,
          ),
        ),
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      });

      // Another record three days later, the same week: no second email
      const again = await activity(athleteId, ago(HOUR), [[5000, 1440]]);
      const second = (await service.newsOf(again.eventActivityId, NOW))!;
      expect(second.record.value).toBe(1440);
      expect(
        await service.sendEmail(second, new Date(NOW.getTime() + 3 * DAY)),
      ).toBe(false);
      // Nor the Monday after, a new week five days later: a provider
      // sending the session again would tell the same record twice
      expect(
        await service.sendEmail(second, new Date(NOW.getTime() + 5 * DAY)),
      ).toBe(false);
      // Seven days after the first, the next one goes
      expect(
        await service.sendEmail(second, new Date(NOW.getTime() + 7 * DAY)),
      ).toBe(true);
      expect(sent).toHaveLength(2);
    });

    it.each([
      ['who turned the recap off', { emailRecap: false }],
      ['whose account is two days old', { createdAt: ago(40 * HOUR) }],
    ])('does not go to someone %s', async (_, user) => {
      const { news: record } = await news(user);
      expect(await service.sendEmail(record, NOW)).toBe(false);
      expect(sent).toHaveLength(0);
      expect(await prisma.lifecycleEmail.count()).toBe(0);
    });

    it('does not go from an instance without email or signature', async () => {
      const { news: record } = await news();
      enabled = false;
      expect(await service.sendEmail(record, NOW)).toBe(false);
      enabled = true;
      env.EMAIL_SIGNATURE = undefined;
      expect(await service.sendEmail(record, NOW)).toBe(false);
      expect(sent).toHaveLength(0);
    });

    it('gives the week back when sending fails, without failing the import', async () => {
      const { news: record } = await news();
      failNext = true;
      expect(await service.sendEmail(record, NOW)).toBe(false);
      expect(await prisma.lifecycleEmail.count()).toBe(0);
      expect(await service.sendEmail(record, NOW)).toBe(true);
    });
  });
});
