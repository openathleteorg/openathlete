import { ConflictException } from '@nestjs/common';

import { Prisma } from '@openathlete/database';
import { SPORT_TYPE } from '@openathlete/shared';

import { SendEmailEvent } from 'src/events/send-email.event';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { AuthUser } from '../decorators/user.decorator';
import { accountFixtureSql } from './account-deletion.fixture';
import { TokenService } from './token.service';
import { UserService } from './user.service';

// Integration test: needs a migrated, disposable PostgreSQL database.
const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );
}

describe('UserService.createAccount (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: UserService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    const config = {
      get: (key: string) =>
        ({
          HASH_PEPPER: 'test-pepper-at-least-32-characters-long',
          APP_URL: 'http://localhost',
        })[key],
    };
    service = new UserService(
      prisma,
      config as never,
      { emit: jest.fn() } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe(
      'TRUNCATE "user", athlete RESTART IDENTITY CASCADE',
    );
  });

  it('notifies a device for the account signed in on it only', async () => {
    const [first, second] = await Promise.all(
      ['first@example.com', 'second@example.com'].map((email) =>
        prisma.user.create({
          data: { email, password: 'x', firstName: 'A', lastName: 'B' },
        }),
      ),
    );
    const tokens = async () =>
      (
        await prisma.user.findMany({
          where: { userId: { in: [first.userId, second.userId] } },
          orderBy: { email: 'asc' },
          select: { pushToken: true },
        })
      ).map((user) => user.pushToken);

    await service.updatePushToken(first as never, 'phone');
    await service.updatePushToken(second as never, 'phone');
    expect(await tokens()).toEqual([null, 'phone']);

    // Signed out of an older device: the current one stays
    await service.removePushToken(second as never, 'tablet');
    expect(await tokens()).toEqual([null, 'phone']);
    await service.removePushToken(second as never, 'phone');
    expect(await tokens()).toEqual([null, null]);
  });

  const account = {
    email: 'Racer@Example.com',
    password: 'Race-Condition-1',
    firstName: 'Race',
    lastName: 'Condition',
  };

  it('creates one account when two sign-ups race, and rejects the other with 409', async () => {
    const results = await Promise.allSettled([
      service.createAccount(account),
      service.createAccount(account),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const [rejected] = results.filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected',
    );
    expect(rejected.reason).toBeInstanceOf(ConflictException);
    await expect(
      prisma.user.count({ where: { email: 'racer@example.com' } }),
    ).resolves.toBe(1);
  });
});

describe('access to an account (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: UserService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    service = new UserService(
      prisma,
      {
        get: (key: string) =>
          ({ HASH_PEPPER: 'test-pepper-at-least-32-characters-long' })[key],
      } as never,
      { emit: jest.fn() } as never,
      new TokenService(prisma),
      {} as never,
      {} as never,
      {} as never,
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe(
      'TRUNCATE "user", athlete RESTART IDENTITY CASCADE',
    );
  });

  /** An account with every other way in: assistant, calendar, push, link */
  async function openAccount() {
    const { userId } = await service.createAccount({
      email: 'ana@example.com',
      password: 'First-Password-1',
      firstName: 'Ana',
      lastName: 'Runner',
    });
    await prisma.user.update({
      where: { userId },
      data: {
        pushToken: 'device',
        athlete: { update: { calendarFeedToken: 'feed' } },
        mcpGrants: {
          create: {
            kind: 'PERSONAL_TOKEN',
            name: 'Assistant',
            tokenHash: 'hash',
          },
        },
        tokens: { create: { token: 'reset-link', type: 'PASSWORD_RESET' } },
      },
    });
    return userId;
  }
  const accessOf = (userId: number) =>
    prisma.user.findUniqueOrThrow({
      where: { userId },
      omit: { password: false, pushToken: false },
      include: {
        athlete: { omit: { calendarFeedToken: false } },
        mcpGrants: true,
        tokens: true,
      },
    });
  const CLOSED = {
    pushToken: null,
    athlete: { calendarFeedToken: null },
    mcpGrants: [],
    tokens: [],
    passwordChangedAt: expect.any(Date),
    emailVerifiedAt: expect.any(Date),
  };

  it('closes every way in when the password is reset', async () => {
    const userId = await openAccount();
    expect(await accessOf(userId)).toMatchObject({ emailVerifiedAt: null });

    await service.passwordReset({
      token: 'reset-link',
      password: 'Second-Password-2',
    });

    const account = await accessOf(userId);
    expect(account).toMatchObject(CLOSED);
    await service.comparePasswords({
      pass_hash: account.password,
      pass_string: 'Second-Password-2',
    });
  });

  it('closes them too when a provider proves the address later', async () => {
    const userId = await openAccount();
    const { password } = await accessOf(userId);

    await service.confirmEmailByProvider(userId, { keepAccess: false });

    const account = await accessOf(userId);
    expect(account).toMatchObject(CLOSED);
    expect(account.password).not.toBe(password);
  });

  it('only records the proof on an account the provider opened', async () => {
    const userId = await openAccount();
    await service.confirmEmailByProvider(userId, { keepAccess: true });
    expect(await accessOf(userId)).toMatchObject({
      emailVerifiedAt: expect.any(Date),
      passwordChangedAt: null,
      pushToken: 'device',
      athlete: { calendarFeedToken: 'feed' },
      mcpGrants: [{ name: 'Assistant' }],
    });
  });
});

describe('UserService.completeOnboarding (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: UserService;
  const emit = jest.fn();

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    const config = {
      get: (key: string) =>
        ({
          HASH_PEPPER: 'test-pepper-at-least-32-characters-long',
          APP_URL: 'http://localhost',
          MIGRATION_HELP_NOTIFY_EMAIL: 'team@example.org',
        })[key],
    };
    service = new UserService(
      prisma,
      config as never,
      { emit } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    emit.mockClear();
    await prisma.$executeRawUnsafe(
      'TRUNCATE "user", athlete RESTART IDENTITY CASCADE',
    );
  });

  it('stores how the user heard of OpenAthlete', async () => {
    const { userId } = await service.createAccount({
      email: 'newcomer@example.com',
      password: 'Newcomer-Passw0rd',
      firstName: 'New',
      lastName: 'Comer',
    });

    await service.completeOnboarding({ userId } as never, {
      roles: ['ATHLETE'],
      acquisitionSource: 'AI_ASSISTANT',
    });

    await expect(
      prisma.user.findUniqueOrThrow({
        where: { userId },
        select: { acquisitionSource: true, onboardingCompleted: true },
      }),
    ).resolves.toEqual({
      acquisitionSource: 'AI_ASSISTANT',
      onboardingCompleted: true,
    });
  });

  it('stores the training profile and puts the target race on the calendar', async () => {
    const { userId } = await service.createAccount({
      email: 'racer@example.com',
      password: 'Racer-Passw0rd',
      firstName: 'Ra',
      lastName: 'Cer',
    });
    await prisma.user.update({
      where: { userId },
      data: { timeZone: 'Pacific/Auckland' },
    });

    await service.completeOnboarding({ userId } as never, {
      roles: ['ATHLETE'],
      practicedSports: [SPORT_TYPE.RUNNING, SPORT_TYPE.TRAIL_RUNNING],
      trainingGoal: 'RACE',
      weeklyTrainingHours: 'FROM_6_TO_10',
      targetRace: { distance: 'MARATHON', date: '2027-04-11', name: 'Paris' },
    });

    await expect(
      prisma.user.findUniqueOrThrow({
        where: { userId },
        select: {
          practicedSports: true,
          trainingGoal: true,
          weeklyTrainingHours: true,
          coachTeamSize: true,
        },
      }),
    ).resolves.toEqual({
      practicedSports: ['RUNNING', 'TRAIL_RUNNING'],
      trainingGoal: 'RACE',
      weeklyTrainingHours: 'FROM_6_TO_10',
      coachTeamSize: null,
    });
    const race = await prisma.event.findFirstOrThrow({
      where: { athlete: { userId }, type: 'COMPETITION' },
      include: { competition: true },
    });
    expect(race.name).toBe('Paris');
    // Noon in Auckland on the day of the race (UTC+12 in April)
    expect(race.startDate.toISOString()).toBe('2027-04-11T00:00:00.000Z');
    expect(race.competition).toMatchObject({
      sport: 'RUNNING',
      goalDistance: 42195,
      priority: 'A',
    });
  });

  it('puts no race on the calendar of a coach who only coaches', async () => {
    const { userId } = await service.createAccount({
      email: 'coach@example.com',
      password: 'Coach-Passw0rd',
      firstName: 'Co',
      lastName: 'Ach',
    });

    await service.completeOnboarding({ userId } as never, {
      roles: ['COACH'],
      coachTeamSize: 'FROM_6_TO_20',
      coachCurrentTool: 'TRAININGPEAKS',
      targetRace: { distance: '10K', date: '2027-04-11' },
      platform: 'MOBILE_WEB',
    });

    await expect(
      prisma.event.count({ where: { athlete: { userId } } }),
    ).resolves.toBe(0);
    await expect(
      prisma.user.findUniqueOrThrow({
        where: { userId },
        select: {
          coachTeamSize: true,
          coachCurrentTool: true,
          onboardingRoles: true,
          onboardingPlatform: true,
        },
      }),
    ).resolves.toEqual({
      coachTeamSize: 'FROM_6_TO_20',
      coachCurrentTool: 'TRAININGPEAKS',
      // Every account holds both roles; this is what they said they do
      onboardingRoles: ['COACH'],
      onboardingPlatform: 'MOBILE_WEB',
    });
    expect(emit).toHaveBeenCalledWith(SendEmailEvent.SLUG, {
      payload: expect.objectContaining({
        type: 'coach-signup-notification',
        to: 'team@example.org',
        replyTo: 'coach@example.com',
        params: expect.objectContaining({
          firstName: 'Co',
          teamSize: 'FROM_6_TO_20',
          tool: 'TRAININGPEAKS',
        }),
      }),
    });
  });

  const welcomes = () =>
    emit.mock.calls
      .filter(([, event]) => event?.payload?.type === 'welcome')
      .map(([, event]) => event.payload);

  it('welcomes an athlete with their watch, once the onboarding is done', async () => {
    const { userId } = await service.createAccount({
      email: 'runner@example.com',
      password: 'Runner-Passw0rd',
      firstName: 'Run',
      lastName: 'Ner',
    });
    // Nothing at sign-up: the role is not known yet
    expect(welcomes()).toEqual([]);

    await service.completeOnboarding({ userId } as never, {
      roles: ['ATHLETE', 'COACH'],
    });
    // Answering the onboarding again sends nothing more
    await service.completeOnboarding({ userId } as never, {
      roles: ['ATHLETE', 'COACH'],
    });

    expect(welcomes()).toEqual([
      expect.objectContaining({
        to: 'runner@example.com',
        params: {
          name: 'Run',
          connections_url: 'http://localhost/dashboard/settings?tab=connectors',
          signature: undefined,
        },
      }),
    ]);
  });

  it('welcomes a coach who does not train with their invitations', async () => {
    const { userId } = await service.createAccount({
      email: 'onlycoach@example.com',
      password: 'Coach-Passw0rd',
      firstName: 'Co',
      lastName: 'Ach',
    });

    await service.completeOnboarding({ userId } as never, {
      roles: ['COACH'],
      coachTeamSize: 'STARTING',
    });

    expect(welcomes()).toEqual([
      expect.objectContaining({
        to: 'onlycoach@example.com',
        params: expect.objectContaining({
          invite_url:
            'http://localhost/dashboard/coach?open=invite&source=welcome_email',
        }),
      }),
    ]);
  });

  it.each(['STARTING', 'FROM_1_TO_5'] as const)(
    'tells the team nothing about a small squad (%s)',
    async (coachTeamSize) => {
      const { userId } = await service.createAccount({
        email: 'starter@example.com',
        password: 'Starter-Passw0rd',
        firstName: 'Star',
        lastName: 'Ter',
      });
      emit.mockClear();

      await service.completeOnboarding({ userId } as never, {
        roles: ['COACH'],
        coachTeamSize,
      });

      expect(emit).not.toHaveBeenCalledWith(SendEmailEvent.SLUG, {
        payload: expect.objectContaining({ type: 'coach-signup-notification' }),
      });
    },
  );

  it('records the signup attribution once, and not after the onboarding', async () => {
    const { userId } = await service.createAccount({
      email: 'visitor@example.com',
      password: 'Visitor-Passw0rd',
      firstName: 'Vis',
      lastName: 'Itor',
    });
    const attribution = () =>
      prisma.user
        .findUniqueOrThrow({
          where: { userId },
          select: { signupAttribution: true },
        })
        .then((user) => user.signupAttribution);

    await service.recordSignupAttribution(userId, {
      utmSource: 'reddit',
      landingPage: '/fr/coaches',
    });
    await service.recordSignupAttribution(userId, { utmSource: 'youtube' });
    await expect(attribution()).resolves.toEqual({
      utmSource: 'reddit',
      landingPage: '/fr/coaches',
    });

    await prisma.user.update({
      where: { userId },
      data: { signupAttribution: Prisma.DbNull, onboardingCompleted: true },
    });
    await service.recordSignupAttribution(userId, { utmSource: 'youtube' });
    await expect(attribution()).resolves.toBeNull();
  });
});

describe('UserService referrals (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: UserService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    const config = {
      get: (key: string) =>
        ({
          HASH_PEPPER: 'test-pepper-at-least-32-characters-long',
          APP_URL: 'http://localhost',
        })[key],
    };
    service = new UserService(
      prisma,
      config as never,
      { emit: jest.fn() } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe(
      'TRUNCATE "user", athlete RESTART IDENTITY CASCADE',
    );
  });

  const signUp = (name: string) =>
    service.createAccount({
      email: `${name}@example.com`,
      password: 'Referral-Passw0rd',
      firstName: name,
      lastName: 'Runner',
    });

  it('gives each user one stable code, even to concurrent first requests', async () => {
    const { userId } = await signUp('inviter');

    const codes = await Promise.all([
      service.getOrCreateReferralCode(userId),
      service.getOrCreateReferralCode(userId),
    ]);

    expect(codes[0]).toMatch(/^[\w-]{12}$/);
    expect(codes[1]).toBe(codes[0]);
    await expect(service.getOrCreateReferralCode(userId)).resolves.toBe(
      codes[0],
    );
  });

  it('records who invited a new user, without keeping the code', async () => {
    const inviter = await signUp('inviter');
    const code = await service.getOrCreateReferralCode(inviter.userId);
    const { userId } = await signUp('partner');

    await service.recordSignupAttribution(userId, {
      utmSource: 'referral',
      utmCampaign: 'partner',
      inviter: code,
    });

    await expect(
      prisma.user.findUniqueOrThrow({
        where: { userId },
        select: {
          referredById: true,
          acquisitionSource: true,
          signupAttribution: true,
        },
      }),
    ).resolves.toEqual({
      referredById: inviter.userId,
      acquisitionSource: 'REFERRAL',
      signupAttribution: { utmSource: 'referral', utmCampaign: 'partner' },
    });
  });

  it('ignores an unknown code or the user’s own', async () => {
    const { userId } = await signUp('partner');
    const own = await service.getOrCreateReferralCode(userId);

    await service.recordSignupAttribution(userId, { inviter: own });
    await service.recordSignupAttribution(userId, {
      utmSource: 'referral',
      inviter: 'unknown-code',
    });

    await expect(
      prisma.user.findUniqueOrThrow({
        where: { userId },
        select: {
          referredById: true,
          acquisitionSource: true,
          signupAttribution: true,
        },
      }),
    ).resolves.toEqual({
      referredById: null,
      acquisitionSource: null,
      signupAttribution: { utmSource: 'referral' },
    });
  });
});

describe('UserService.updateAccount (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: UserService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    service = new UserService(
      prisma,
      { get: () => undefined } as never,
      { emit: jest.fn() } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
    for (const sql of accountFixtureSql) await prisma.$executeRawUnsafe(sql);
  }, 20000);

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('moves the load with the activities when the time zone changes', async () => {
    // The fixture's run, of athlete 2001 (user 1001)
    await prisma.event.update({
      where: { eventId: 3002 },
      data: { startDate: new Date('2026-11-18T18:00:00Z') },
    });
    const loadDayIn = async (timeZone: string) => {
      await service.updateAccount({ userId: 1001 } as AuthUser, { timeZone });
      const entry = await prisma.trainingLoadEntry.findFirstOrThrow({
        where: { activityId: 3501 },
      });
      return entry.date.toISOString().slice(0, 10);
    };

    expect(await loadDayIn('UTC')).toBe('2026-11-18');
    expect(await loadDayIn('Pacific/Auckland')).toBe('2026-11-19');
    expect(await loadDayIn('America/Montreal')).toBe('2026-11-18');
  });
});
