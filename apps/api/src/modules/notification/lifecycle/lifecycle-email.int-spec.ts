import { ConfigService } from '@nestjs/config';

import { ApiEnvSchemaType, TERMS_OF_SALE_VERSION } from '@openathlete/shared';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { TransparencyService } from 'src/modules/subscription/services/transparency.service';

import {
  EmailTransportService,
  OutgoingEmail,
} from '../services/email-transport.service';
import { LifecycleEmailScheduler } from './lifecycle-email.scheduler';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// A Monday, 10:00 UTC, early in the month: every email can go out
const NOW = new Date('2026-11-02T10:00:00Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);

describe('lifecycle emails (PostgreSQL)', () => {
  let prisma: PrismaService;
  let sent: OutgoingEmail[];
  let failNext: boolean;
  let env: Partial<ApiEnvSchemaType>;
  let scheduler: LifecycleEmailScheduler;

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
    env = {
      EMAIL_SIGNATURE: 'Tristan',
      APP_URL: 'https://app.example',
      API_PUBLIC_URL: 'https://api.example',
      JWT_SECRET_KEY: 'secret',
    };
    const transport = {
      isEnabled: () => true,
      send: async (email: OutgoingEmail) => {
        if (failNext) {
          failNext = false;
          throw new Error('Brevo is down');
        }
        sent.push(email);
        return true;
      },
    } as unknown as EmailTransportService;
    const config = {
      get: (key: keyof ApiEnvSchemaType) => env[key],
    } as unknown as ConfigService<ApiEnvSchemaType, true>;
    scheduler = new LifecycleEmailScheduler(
      prisma,
      transport,
      config,
      new TransparencyService(prisma, config),
    );
  });

  let nextId = 1;
  const createUser = (
    overrides: { createdAt?: Date; onboardingCompleted?: boolean } = {},
  ) => {
    const id = nextId++;
    return prisma.user.create({
      data: {
        email: `runner${id}@example.com`,
        password: 'x',
        firstName: 'Ana',
        lastName: 'Lopez',
        language: 'EN',
        timeZone: 'UTC',
        onboardingCompleted: overrides.onboardingCompleted ?? true,
        createdAt: overrides.createdAt ?? ago(30 * HOUR),
        athlete: { create: {} },
      },
      select: { userId: true, athlete: { select: { athleteId: true } } },
    });
  };

  const addActivity = (athleteId: number, startDate: Date, distance: number) =>
    prisma.event.create({
      data: {
        name: `Run of ${startDate.toISOString().slice(0, 10)}`,
        type: 'ACTIVITY',
        startDate,
        endDate: new Date(startDate.getTime() + HOUR),
        athleteId,
        activity: {
          create: {
            distance,
            elevationGain: 50,
            movingTime: 3600,
            averageSpeed: 3,
            maxSpeed: 4,
            externalId: `${athleteId}-${startDate.getTime()}`,
            sport: 'RUNNING',
          },
        },
      },
    });

  it('reminds a new account to connect a watch, once', async () => {
    const user = await createUser();
    // Robots never finish onboarding
    await createUser({ onboardingCompleted: false });

    expect(await scheduler.sendLifecycleEmails(NOW)).toBe(1);
    expect(await scheduler.sendLifecycleEmails(NOW)).toBe(0);

    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('runner1@example.com');
    expect(sent[0].subject).toBe("Your watch isn't connected yet");
    expect(sent[0].senderName).toBe('Tristan · OpenAthlete');
    expect(sent[0].headers).toEqual({
      'List-Unsubscribe': expect.stringMatching(
        new RegExp(
          `^<https://api\\.example/emails/unsubscribe\\?token=${user.userId}\\.tips\\.[\\w-]+>$`,
        ),
      ),
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
    expect(sent[0].text).toContain(
      'https://app.example/dashboard/settings?tab=connectors',
    );
    expect(
      await prisma.lifecycleEmail.findMany({
        select: { userId: true, kind: true, ref: true },
      }),
    ).toEqual([{ userId: user.userId, kind: 'CONNECT_REMINDER', ref: '' }]);
  });

  it('gives the claim back when sending fails, to try again later', async () => {
    await createUser();
    failNext = true;

    expect(await scheduler.sendLifecycleEmails(NOW)).toBe(0);
    expect(await prisma.lifecycleEmail.count()).toBe(0);

    expect(await scheduler.sendLifecycleEmails(NOW)).toBe(1);
  });

  it('sends nothing without a signature', async () => {
    await createUser();
    env.EMAIL_SIGNATURE = undefined;

    expect(await scheduler.sendLifecycleEmails(NOW)).toBe(0);
    expect(sent).toEqual([]);
  });

  it('tells, with figures, when the history is in', async () => {
    const user = await createUser({ createdAt: ago(3 * DAY) });
    const athleteId = user.athlete!.athleteId;
    await prisma.providerAccount.create({
      data: {
        athleteId,
        provider: 'GARMIN',
        accessToken: 'x',
        createdAt: ago(2 * DAY),
        fullImportCompletedAt: ago(DAY),
      },
    });
    await addActivity(athleteId, new Date('2025-03-10T07:00:00Z'), 8000);
    await addActivity(athleteId, ago(3 * DAY), 10_000);
    await addActivity(athleteId, ago(10 * DAY), 12_500);

    expect(await scheduler.sendLifecycleEmails(NOW)).toBe(1);
    expect(sent[0].subject).toBe('3 sessions imported');
    expect(sent[0].text).toContain(
      'Your Garmin history is in: 3 sessions since March 2025.',
    );
    expect(sent[0].text).toContain(
      'Sessions: 2\nDistance: 22.5 km\nTime: 2h 00m',
    );
    expect(sent[0].text).toContain(
      'Add my race: https://app.example/dashboard/calendar',
    );
  });

  /** Someone who ran four times in October, a recap away from being due */
  const aRegularOfOctober = async () => {
    const user = await createUser({ createdAt: ago(200 * DAY) });
    const athleteId = user.athlete!.athleteId;
    await prisma.providerAccount.create({
      data: {
        athleteId,
        provider: 'STRAVA',
        accessToken: 'x',
        createdAt: ago(200 * DAY),
      },
    });
    // Already told about the import, long ago, and planning: only the recap is due
    await prisma.lifecycleEmail.create({
      data: {
        userId: user.userId,
        kind: 'IMPORT_DONE',
        sentAt: ago(190 * DAY),
      },
    });
    await prisma.event.create({
      data: {
        name: 'Tempo',
        type: 'TRAINING',
        startDate: ago(-DAY),
        endDate: ago(-DAY),
        athleteId,
      },
    });
    for (const day of [3, 8, 15, 22]) {
      await addActivity(
        athleteId,
        new Date(`2026-10-${String(day).padStart(2, '0')}T07:00:00Z`),
        10_000,
      );
    }
    await addActivity(athleteId, new Date('2026-09-12T07:00:00Z'), 20_000);

    return user;
  };

  it('recaps the past month of a regular, on its own list', async () => {
    const user = await aRegularOfOctober();

    // Never on a Monday, the day of the weekly email
    expect(await scheduler.sendLifecycleEmails(NOW)).toBe(0);
    // Its Monday email went out: two days later, the recap goes
    await prisma.lifecycleEmail.create({
      data: {
        userId: user.userId,
        kind: 'WEEKLY_RECAP',
        ref: '2026-11-02',
        sentAt: new Date('2026-11-02T07:00:00Z'),
      },
    });
    expect(
      await scheduler.sendLifecycleEmails(new Date(NOW.getTime() + DAY)),
    ).toBe(0);
    expect(
      await scheduler.sendLifecycleEmails(new Date(NOW.getTime() + 2 * DAY)),
    ).toBe(1);
    expect(sent[0].subject).toBe('October: 40 km in 4 sessions');
    expect(sent[0].text).toContain("That's 100% more than in September.");
    expect(sent[0].headers!['List-Unsubscribe']).toContain(
      `token=${user.userId}.recap.`,
    );
    expect(
      await prisma.lifecycleEmail.findFirst({
        where: { kind: 'MONTHLY_RECAP' },
        select: { ref: true },
      }),
    ).toEqual({ ref: '2026-10' });
  });

  it('adds the share of the costs covered to the recap, for who asked for news', async () => {
    env.STRIPE_SECRET_KEY = 'sk_test';
    // The running costs (the first funding tier), in euros a month
    Object.assign(env, {
      TRANSPARENCY_TIER_1_EUR: 10,
      TRANSPARENCY_TIER_2_EUR: 100,
      TRANSPARENCY_TIER_3_EUR: 1000,
      TRANSPARENCY_TIER_4_EUR: 2000,
    });
    const user = await aRegularOfOctober();
    const other = await aRegularOfOctober();
    const supporter = await aRegularOfOctober();
    for (const { userId } of [user, other, supporter]) {
      await prisma.lifecycleEmail.create({
        data: {
          userId,
          kind: 'WEEKLY_RECAP',
          ref: '2026-11-02',
          sentAt: new Date('2026-11-02T07:00:00Z'),
        },
      });
    }
    // A commercial line: for those who asked for news, never a Supporter
    await prisma.user.updateMany({
      where: { userId: { in: [user.userId, supporter.userId] } },
      data: { emailNewsConsentAt: ago(30 * DAY) },
    });
    await prisma.subscription.create({
      data: {
        userId: supporter.userId,
        plan: 'SUPPORTER',
        status: 'active',
        billingInterval: 'year',
        amountCents: 5000,
      },
    });

    expect(
      await scheduler.sendLifecycleEmails(new Date(NOW.getTime() + 2 * DAY)),
    ).toBe(3);
    const emails = new Map(
      (
        await prisma.user.findMany({ select: { userId: true, email: true } })
      ).map(({ userId, email }) => [userId, email]),
    );
    const textTo = (userId: number) =>
      sent.find((email) => email.to === emails.get(userId))?.text;
    // 50 € a year is 3.47 € a month before VAT, of 10 € of costs
    expect(textTo(user.userId)).toContain(
      "Supporters cover 34% of OpenAthlete's costs.",
    );
    expect(textTo(user.userId)).toContain('tab=subscription');
    expect(textTo(other.userId)).not.toContain('Supporters');
    expect(textTo(supporter.userId)).not.toContain('Supporters');
  });

  it('tells a subscriber once that the terms of sale changed', async () => {
    env.STRIPE_SECRET_KEY = 'sk_test';
    const since = new Date(`${TERMS_OF_SALE_VERSION}T00:00:00Z`);
    const paying = (start: Date) =>
      createUser({ createdAt: ago(400 * DAY) }).then(async (user) => {
        await prisma.subscription.create({
          data: {
            userId: user.userId,
            plan: 'SUPPORTER',
            status: 'active',
            provider: 'stripe',
            billingInterval: 'year',
            amountCents: 5000,
            currentPeriodStart: start,
          },
        });
        return user;
      });
    // One paid under the older terms, the other accepted the new ones
    const before = await paying(new Date(since.getTime() - 30 * DAY));
    await paying(new Date(since.getTime() + HOUR));
    // A free account is no customer
    await createUser({ createdAt: ago(400 * DAY) });

    // Deployed ahead of the day the version is dated: not a word yet
    expect(
      await scheduler.sendLifecycleEmails(
        new Date(since.getTime() - 14 * HOUR),
      ),
    ).toBe(0);
    const at = new Date(since.getTime() + 10 * HOUR);
    expect(await scheduler.sendLifecycleEmails(at)).toBe(1);
    const { email } = await prisma.user.findUniqueOrThrow({
      where: { userId: before.userId },
      select: { email: true },
    });
    expect(sent[0].to).toBe(email);
    expect(sent[0].subject).toContain('terms of sale');
    expect(sent[0].text).toContain('https://openathlete.org/terms-of-sale');
    // A notice about the contract: no list to unsubscribe from
    expect(sent[0].headers?.['List-Unsubscribe']).toBeUndefined();
    expect(
      await prisma.lifecycleEmail.findMany({
        where: { kind: 'TERMS_UPDATED' },
        select: { userId: true, ref: true },
      }),
    ).toEqual([{ userId: before.userId, ref: TERMS_OF_SALE_VERSION }]);

    // Once per version
    expect(
      await scheduler.sendLifecycleEmails(new Date(at.getTime() + 3 * DAY)),
    ).toBe(0);
  });

  it('announces the end of a one-time payment, then says it ended', async () => {
    env.STRIPE_SECRET_KEY = 'sk_test';
    const end = new Date(NOW.getTime() + 10 * DAY);
    const user = await createUser({ createdAt: ago(400 * DAY) });
    await prisma.subscription.create({
      data: {
        userId: user.userId,
        plan: 'SUPPORTER',
        status: 'active',
        provider: 'stripe',
        billingInterval: 'once',
        amountCents: 5000,
        currentPeriodStart: new Date(end.getTime() - 365 * DAY),
        currentPeriodEnd: end,
      },
    });
    // A yearly subscriber near their renewal hears nothing of this
    const yearly = await createUser({ createdAt: ago(400 * DAY) });
    await prisma.subscription.create({
      data: {
        userId: yearly.userId,
        plan: 'SUPPORTER',
        status: 'active',
        provider: 'stripe',
        billingInterval: 'year',
        currentPeriodStart: new Date(end.getTime() - 365 * DAY),
        currentPeriodEnd: end,
      },
    });
    const kinds = () =>
      prisma.lifecycleEmail.findMany({
        where: {
          kind: { in: ['SUPPORTER_ONCE_ENDING', 'SUPPORTER_ONCE_ENDED'] },
        },
        orderBy: { sentAt: 'asc' },
        select: { userId: true, kind: true, ref: true },
      });
    const ref = end.toISOString().slice(0, 10);

    expect(await scheduler.sendLifecycleEmails(NOW)).toBe(1);
    expect(sent[0].subject).toContain('your support ends on');
    expect(sent[0].text).toContain('nothing renews by itself');
    expect(sent[0].text).toContain('tab=subscription');
    // About a payment they made: no list to unsubscribe from
    expect(sent[0].headers?.['List-Unsubscribe']).toBeUndefined();
    expect(
      await scheduler.sendLifecycleEmails(new Date(NOW.getTime() + DAY)),
    ).toBe(0);

    // The months ran out; the job that settles the status has not passed
    const after = new Date(end.getTime() + DAY);
    expect(await scheduler.sendLifecycleEmails(after)).toBe(1);
    expect(sent[1].subject).toBe('your year of support has ended');
    expect(await kinds()).toEqual([
      { userId: user.userId, kind: 'SUPPORTER_ONCE_ENDING', ref },
      { userId: user.userId, kind: 'SUPPORTER_ONCE_ENDED', ref },
    ]);

    // Settled since: neither a second word, nor the email of a cancellation
    await prisma.subscription.update({
      where: { userId: user.userId },
      data: { status: 'canceled' },
    });
    expect(
      await scheduler.sendLifecycleEmails(new Date(after.getTime() + 3 * DAY)),
    ).toBe(0);
  });
});
