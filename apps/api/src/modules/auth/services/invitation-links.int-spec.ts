import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { ApiEnvSchemaType } from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import {
  COACH_USER_ID,
  DELETED_ATHLETE_ID,
  DELETED_USER_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { AthleteService } from 'src/modules/core/services/athlete.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription';

import { AthleteInvitationService } from './athlete-invitation.service';
import { CoachInvitationService } from './coach-invitation.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

describe('invitation links (PostgreSQL)', () => {
  let prisma: PrismaService;
  let coachInvitations: CoachInvitationService;
  let athleteInvitations: AthleteInvitationService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    const deps = [
      prisma,
      // Answers every key: this instance sends emails
      { get: () => 'http://localhost' } as unknown as ConfigService<
        ApiEnvSchemaType,
        true
      >,
      { emit: jest.fn() } as unknown as EventEmitter2,
      {
        assertCanAddAthlete: jest.fn().mockResolvedValue(undefined),
        hasRoomForAthlete: jest.fn().mockResolvedValue(true),
      } as unknown as FeatureAccessService,
    ] as const;
    coachInvitations = new CoachInvitationService(...deps);
    athleteInvitations = new AthleteInvitationService(...deps);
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

  /** A new account, as a sign-up with the link creates it. */
  const signUp = async (email: string) =>
    (
      await prisma.user.create({
        data: {
          email,
          password: 'hash',
          firstName: 'New',
          lastName: 'User',
          athlete: { create: {} },
        },
      })
    ).userId;

  const coachesOf = (athleteId: number) =>
    prisma.coachAthlete.findMany({ where: { athleteId } });

  describe('a coach invitation', () => {
    beforeEach(() =>
      prisma.coachInvitation.create({
        data: {
          email: 'new-coach@example.com',
          athleteUserId: DELETED_USER_ID,
          token: 'coach-link',
        },
      }),
    );

    it('works once, then is spent', async () => {
      const first = await signUp('new-coach@example.com');
      await coachInvitations.consumeInvitation('coach-link', first);
      expect(await coachInvitations.verifyInvitationToken('coach-link')).toBe(
        null,
      );

      const second = await signUp('someone-else@example.com');
      await expect(
        coachInvitations.consumeInvitation('coach-link', second),
      ).rejects.toThrow('Invalid or expired invitation token');
      expect(
        (await coachesOf(DELETED_ATHLETE_ID)).map((link) => link.userId),
      ).toEqual(expect.not.arrayContaining([second]));
      expect(await coachesOf(DELETED_ATHLETE_ID)).toContainEqual(
        expect.objectContaining({
          userId: first,
          origin: 'INVITED_BY_ATHLETE',
        }),
      );
    });

    it('lets only one of two simultaneous sign-ups in', async () => {
      const [a, b] = [
        await signUp('a@example.com'),
        await signUp('b@example.com'),
      ];
      const results = await Promise.allSettled([
        coachInvitations.consumeInvitation('coach-link', a),
        coachInvitations.consumeInvitation('coach-link', b),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const joined = (await coachesOf(DELETED_ATHLETE_ID)).filter((link) =>
        [a, b].includes(link.userId),
      );
      expect(joined).toHaveLength(1);
    });
  });

  it('spends an athlete invitation once, even when two sign-ups race', async () => {
    await prisma.athleteInvitation.create({
      data: {
        email: 'runner@example.com',
        userId: COACH_USER_ID,
        token: 'athlete-link',
      },
    });
    const [a, b] = [
      await signUp('runner@example.com'),
      await signUp('other@example.com'),
    ];
    const results = await Promise.allSettled([
      athleteInvitations.consumeInvitation('athlete-link', a),
      athleteInvitations.consumeInvitation('athlete-link', b),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    // One link, which remembers how it was made
    expect(
      await prisma.coachAthlete.findMany({
        where: { userId: COACH_USER_ID, athlete: { userId: { in: [a, b] } } },
        select: { origin: true },
      }),
    ).toEqual([{ origin: 'INVITED_BY_COACH' }]);
  });

  it('invites a list of athletes and says what became of each address', async () => {
    const existing = await signUp('has-account@example.com');

    const first = await athleteInvitations.bulkCreateInvitations(
      COACH_USER_ID,
      [
        'new@example.com',
        'has-account@example.com',
        // The fixture's athlete, already coached by this coach
        'athlete@example.com',
        'coach@example.com',
        'not-an-email',
      ],
    );
    expect(first).toEqual({
      invited: 2,
      results: [
        { email: 'new@example.com', result: 'INVITED' },
        { email: 'has-account@example.com', result: 'INVITED' },
        { email: 'athlete@example.com', result: 'ALREADY_LINKED' },
        { email: 'coach@example.com', result: 'SELF' },
        { email: 'not-an-email', result: 'INVALID' },
      ],
    });

    // Sent again, both open invitations are kept and not re-sent
    const again = await athleteInvitations.bulkCreateInvitations(
      COACH_USER_ID,
      ['new@example.com', 'has-account@example.com'],
    );
    expect(again.results.map((r) => r.result)).toEqual([
      'ALREADY_INVITED',
      'ALREADY_INVITED',
    ]);
    expect(
      await prisma.athleteInvitation.count({
        where: {
          userId: COACH_USER_ID,
          email: { in: ['new@example.com', 'has-account@example.com'] },
        },
      }),
    ).toBe(2);
    expect(
      await athleteInvitations.getPendingInvitationsForAthlete(existing),
    ).toHaveLength(1);
  });

  // Invited by email, then signed up from the app stores without the link
  it('sends an open invitation again, three days after its last email', async () => {
    const DAY = 24 * 3_600_000;
    const sent = new Date('2026-12-01T10:00:00Z');
    const { athleteInvitationId } = await prisma.athleteInvitation.create({
      data: {
        userId: COACH_USER_ID,
        email: 'late@example.com',
        token: 'late-token',
        createdAt: sent,
      },
    });
    const at = (days: number) => new Date(sent.getTime() + days * DAY);

    await expect(
      athleteInvitations.resendInvitation(
        COACH_USER_ID,
        athleteInvitationId,
        at(2),
      ),
    ).rejects.toMatchObject({ status: 429 });
    await expect(
      athleteInvitations.resendInvitation(
        DELETED_USER_ID,
        athleteInvitationId,
        at(4),
      ),
    ).rejects.toMatchObject({ status: 404 });

    // A double click sends it once
    const results = await Promise.allSettled([
      athleteInvitations.resendInvitation(
        COACH_USER_ID,
        athleteInvitationId,
        at(4),
      ),
      athleteInvitations.resendInvitation(
        COACH_USER_ID,
        athleteInvitationId,
        at(4),
      ),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    // It counts as a reminder, and the link lives seven days from it
    expect(
      await prisma.athleteInvitation.findUnique({
        where: { athleteInvitationId },
        select: { reminderCount: true, remindedAt: true },
      }),
    ).toEqual({ reminderCount: 1, remindedAt: at(4) });
    await expect(
      athleteInvitations.resendInvitation(
        COACH_USER_ID,
        athleteInvitationId,
        at(6),
      ),
    ).rejects.toMatchObject({ status: 429 });

    // The invitee asked for no more emails about it
    await prisma.athleteInvitation.update({
      where: { athleteInvitationId },
      data: { remindersStoppedAt: at(6) },
    });
    await expect(
      athleteInvitations.resendInvitation(
        COACH_USER_ID,
        athleteInvitationId,
        at(9),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  describe('an invitation sent before the account existed', () => {
    it('is offered to the athlete, who accepts it once', async () => {
      const { athleteInvitationId } = await prisma.athleteInvitation.create({
        data: {
          email: 'store@example.com',
          userId: COACH_USER_ID,
          token: 'unused-link',
        },
      });
      const athleteUserId = await signUp('Store@Example.com');

      const pending =
        await athleteInvitations.getPendingInvitationsForAthlete(athleteUserId);
      expect(pending.map((i) => i.athleteInvitationId)).toEqual([
        athleteInvitationId,
      ]);

      const results = await Promise.allSettled([
        athleteInvitations.acceptInvitation(athleteUserId, athleteInvitationId),
        athleteInvitations.acceptInvitation(athleteUserId, athleteInvitationId),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(
        await prisma.coachAthlete.count({
          where: { userId: COACH_USER_ID, athlete: { userId: athleteUserId } },
        }),
      ).toBe(1);
      expect(
        await athleteInvitations.getPendingInvitationsForAthlete(athleteUserId),
      ).toEqual([]);
    });

    it('is offered to the coach it names by email, and to nobody else', async () => {
      const { coachInvitationId } = await prisma.coachInvitation.create({
        data: {
          email: 'store-coach@example.com',
          athleteUserId: DELETED_USER_ID,
          token: 'unused-coach-link',
        },
      });
      const coachUserId = await signUp('store-coach@example.com');
      const stranger = await signUp('stranger@example.com');

      expect(
        await coachInvitations.getPendingInvitationsForCoach(stranger),
      ).toEqual([]);
      await expect(
        coachInvitations.acceptInvitation(stranger, coachInvitationId),
      ).rejects.toThrow('This invitation is not for you');

      // Signed up with a password: nothing says they read this mailbox yet
      expect(
        await coachInvitations.getPendingInvitationsForCoach(coachUserId),
      ).toMatchObject([
        { emailUnconfirmed: true, athleteUser: { firstName: '', email: '' } },
      ]);
      await expect(
        coachInvitations.acceptInvitation(coachUserId, coachInvitationId),
      ).rejects.toMatchObject({
        response: { code: 'COACH_EMAIL_UNCONFIRMED' },
      });
      await expect(
        coachInvitations.confirmEmail(stranger, 'unused-coach-link'),
      ).rejects.toThrow('Invitation not found');
      await coachInvitations.confirmEmail(coachUserId, 'unused-coach-link');

      const pending =
        await coachInvitations.getPendingInvitationsForCoach(coachUserId);
      expect(pending[0]).not.toHaveProperty('token');
      expect(pending.map((i) => i.coachInvitationId)).toEqual([
        coachInvitationId,
      ]);
      await coachInvitations.acceptInvitation(coachUserId, coachInvitationId);
      expect(
        (await coachesOf(DELETED_ATHLETE_ID)).map((link) => link.userId),
      ).toContain(coachUserId);
      expect(
        await prisma.coachInvitation.findUnique({
          where: { coachInvitationId },
        }),
      ).toMatchObject({ status: 'ACCEPTED', coachUserId });
    });
  });
});

describe("an athlete's coaches (PostgreSQL)", () => {
  let prisma: PrismaService;
  let athletes: AthleteService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    athletes = new AthleteService(
      prisma,
      new CaslAbilityFactory(),
      {} as AthleteInvitationService,
      {} as CoachInvitationService,
      null as never,
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('follows the athlete profile, whose id is not the user id', async () => {
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
    for (const sql of accountFixtureSql) await prisma.$executeRawUnsafe(sql);
    // Someone else's athlete profile has the id of user 1001, and a coach
    await prisma.user.create({
      data: {
        userId: 3001,
        email: 'other@example.com',
        password: 'hash',
        firstName: 'Other',
        lastName: 'Athlete',
        athlete: { create: { athleteId: DELETED_USER_ID } },
      },
    });
    await prisma.user.create({
      data: {
        userId: 3002,
        email: 'other-coach@example.com',
        password: 'hash',
        firstName: 'Other',
        lastName: 'Coach',
        coachAthletes: { create: { athleteId: DELETED_USER_ID } },
      },
    });

    const coaches = await athletes.getMyCoaches(DELETED_USER_ID);
    // User 1001's own coach, the fixture's 1002, and nobody else's
    expect(coaches).toEqual([
      expect.objectContaining({ userId: COACH_USER_ID }),
    ]);
    expect(Object.keys(coaches[0]).sort()).toEqual([
      'club',
      'email',
      'firstName',
      'lastName',
      'userId',
    ]);
  });
});
