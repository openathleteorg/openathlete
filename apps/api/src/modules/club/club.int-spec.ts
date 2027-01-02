import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  ApiEnvSchemaType,
  DEMO_ATHLETE_NOT_ALLOWED,
} from '@openathlete/shared';

import { AccountDeletionService } from 'src/modules/auth/services/account-deletion.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';
import { StripeService } from 'src/modules/subscription/services/stripe.service';

import { AthleteGroupService } from './athlete-group.service';
import { ClubInvitationService } from './club-invitation.service';
import { ClubJoinLinkService } from './club-join-link.service';
import { opensAClub } from './club-join-token';
import { ClubService } from './club.service';

// Integration test: needs a migrated, disposable PostgreSQL database.
const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

describe('clubs (PostgreSQL)', () => {
  let prisma: PrismaService;
  let clubs: ClubService;
  let joinLinks: ClubJoinLinkService;
  let groups: AthleteGroupService;
  let invitations: ClubInvitationService;
  const emit = jest.fn();
  const billing = { billingEnabled: false };
  let features: FeatureAccessService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    clubs = new ClubService(prisma);
    // The real rules of club capacity; billing is off unless a test sells
    features = new FeatureAccessService(
      {} as never,
      billing as StripeService,
      prisma,
      { get: () => undefined } as never,
    );
    joinLinks = new ClubJoinLinkService(
      prisma,
      {
        get: () => 'http://localhost',
      } as unknown as ConfigService<ApiEnvSchemaType, true>,
      features,
    );
    groups = new AthleteGroupService(prisma);
    invitations = new ClubInvitationService(
      prisma,
      { get: () => 'http://localhost' } as unknown as ConfigService<
        ApiEnvSchemaType,
        true
      >,
      { emit } as never,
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
    billing.billingEnabled = false;
  });

  const signUp = async (name: string, roles: ('ATHLETE' | 'COACH')[]) => {
    const user = await prisma.user.create({
      data: {
        email: `${name}@example.com`,
        password: 'hash',
        firstName: name,
        lastName: 'Test',
        roles,
        athlete: { create: {} },
      },
      select: { userId: true, athlete: { select: { athleteId: true } } },
    });
    return { userId: user.userId, athleteId: user.athlete!.athleteId };
  };

  /** Every link, as "coach>athlete@club" with the club null for own links */
  const links = async () =>
    (
      await prisma.coachAthlete.findMany({
        select: { userId: true, athleteId: true, clubId: true },
        orderBy: [{ userId: 'asc' }, { athleteId: 'asc' }],
      })
    ).map((l) => `${l.userId}>${l.athleteId}@${l.clubId}`);

  /** A club with an owner, a coach and two athletes, all through links */
  const setUpClub = async () => {
    const owner = await signUp('owner', ['ATHLETE', 'COACH']);
    const coach = await signUp('coach', ['ATHLETE']);
    const ana = await signUp('ana', ['ATHLETE']);
    const ben = await signUp('ben', ['ATHLETE']);
    const { clubId } = await clubs.create(owner.userId, { name: 'Club' });
    const { athlete, staff } = await joinLinks.getLinks(owner.userId, clubId);
    await joinLinks.accept(coach.userId, staff.token);
    await joinLinks.accept(ana.userId, athlete.token);
    await joinLinks.accept(ben.userId, athlete.token);
    return { clubId, owner, coach, ana, ben, athlete, staff };
  };

  it('gives the club staff access to every athlete who joins', async () => {
    const { clubId, owner, coach, ana, ben } = await setUpClub();

    expect(await links()).toEqual([
      `${owner.userId}>${ana.athleteId}@${clubId}`,
      `${owner.userId}>${ben.athleteId}@${clubId}`,
      `${coach.userId}>${ana.athleteId}@${clubId}`,
      `${coach.userId}>${ben.athleteId}@${clubId}`,
    ]);
    // Joining through the staff link makes a coach of the user
    const { roles } = await prisma.user.findUniqueOrThrow({
      where: { userId: coach.userId },
    });
    expect(roles).toContain('COACH');
  });

  it('joins a double submit once', async () => {
    const owner = await signUp('owner', ['COACH']);
    const ana = await signUp('ana', ['ATHLETE']);
    const { clubId } = await clubs.create(owner.userId, { name: 'Club' });
    const { athlete } = await joinLinks.getLinks(owner.userId, clubId);

    const results = await Promise.all([
      joinLinks.accept(ana.userId, athlete.token),
      joinLinks.accept(ana.userId, athlete.token),
    ]);
    expect(results.map((r) => r.alreadyMember).sort()).toEqual([false, true]);
    expect(await prisma.clubMember.count({ where: { clubId } })).toBe(2);
    expect(await links()).toHaveLength(1);
  });

  it('stops a rotated link', async () => {
    const owner = await signUp('owner', ['COACH']);
    const ana = await signUp('ana', ['ATHLETE']);
    const { clubId } = await clubs.create(owner.userId, { name: 'Club' });
    const before = await joinLinks.getLinks(owner.userId, clubId);
    const after = await joinLinks.rotate(owner.userId, clubId, 'athlete');

    expect(after.athlete.token).not.toBe(before.athlete.token);
    expect(after.staff.token).toBe(before.staff.token);
    await expect(
      joinLinks.accept(ana.userId, before.athlete.token),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('opens sign-up with a live link or an unused invitation only', async () => {
    const owner = await signUp('owner', ['COACH']);
    const { clubId } = await clubs.create(owner.userId, { name: 'Club' });
    const { athlete, staff } = await joinLinks.getLinks(owner.userId, clubId);
    expect(await opensAClub(prisma, athlete.token)).toBe(true);
    expect(await opensAClub(prisma, staff.token)).toBe(true);
    expect(await opensAClub(prisma, 'not-a-club-token')).toBe(false);

    await prisma.club.update({
      where: { clubId },
      data: { athleteJoinExpiresAt: new Date(Date.now() - 60_000) },
    });
    expect(await opensAClub(prisma, athlete.token)).toBe(false);

    const invitation = await prisma.clubInvitation.create({
      data: {
        clubId,
        email: 'ana@example.com',
        role: 'ATHLETE',
        token: 'personal-invitation-token',
      },
    });
    expect(await opensAClub(prisma, invitation.token)).toBe(true);
    await prisma.clubInvitation.update({
      where: { clubInvitationId: invitation.clubInvitationId },
      data: { acceptedAt: new Date() },
    });
    expect(await opensAClub(prisma, invitation.token)).toBe(false);
  });

  it('limits an assistant to the athletes of their groups', async () => {
    const { clubId, owner, ana, ben, staff } = await setUpClub();
    const assistant = await signUp('assistant', ['ATHLETE']);
    await joinLinks.accept(assistant.userId, staff.token);
    await clubs.updateMemberRole(
      owner.userId,
      clubId,
      assistant.userId,
      'ASSISTANT',
    );
    const coachedBy = async (userId: number) =>
      (
        await prisma.coachAthlete.findMany({
          where: { userId },
          select: { athleteId: true },
        })
      ).map((l) => l.athleteId);
    expect(await coachedBy(assistant.userId)).toEqual([]);

    // Entrusted with a group, the assistant coaches its sub-groups too
    const track = await groups.create(owner.userId, { name: 'Track', clubId });
    const juniors = await groups.create(owner.userId, {
      name: 'Juniors',
      clubId,
      parentId: track.athleteGroupId,
    });
    await groups.addAthletes(owner.userId, juniors.athleteGroupId, [
      ana.athleteId,
    ]);
    await groups.setStaff(owner.userId, track.athleteGroupId, [
      assistant.userId,
    ]);
    expect(await coachedBy(assistant.userId)).toEqual([ana.athleteId]);

    // The assistant sees the club's staff and their own athletes only
    const seen = await clubs.get(assistant.userId, clubId);
    expect(seen.members.map((m) => m.userId)).not.toContain(ben.userId);
    expect(seen.members.map((m) => m.userId)).toContain(ana.userId);
    await expect(
      groups.create(assistant.userId, { name: 'Mine', clubId }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await groups.removeAthlete(
      owner.userId,
      juniors.athleteGroupId,
      ana.athleteId,
    );
    expect(await coachedBy(assistant.userId)).toEqual([]);
  });

  it('shows athletes the staff only, without emails', async () => {
    const { clubId, ana, ben } = await setUpClub();
    const seen = await clubs.get(ana.userId, clubId);

    expect(seen.members.map((m) => m.role).sort()).toEqual([
      'ATHLETE',
      'COACH',
      'OWNER',
    ]);
    expect(seen.members.map((m) => m.userId)).not.toContain(ben.userId);
    expect(seen.members.every((m) => m.email === null)).toBe(true);
    expect(seen.memberCount).toBeNull();
    await expect(groups.list(ana.userId, clubId)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('keeps the link a coach and athlete made themselves', async () => {
    const owner = await signUp('owner', ['COACH']);
    const ana = await signUp('ana', ['ATHLETE']);
    await prisma.coachAthlete.create({
      data: { userId: owner.userId, athleteId: ana.athleteId },
    });
    const { clubId } = await clubs.create(owner.userId, { name: 'Club' });
    const { athlete } = await joinLinks.getLinks(owner.userId, clubId);

    await joinLinks.accept(ana.userId, athlete.token);
    expect(await links()).toEqual([`${owner.userId}>${ana.athleteId}@null`]);

    await clubs.removeMember(ana.userId, clubId, ana.userId);
    expect(await links()).toEqual([`${owner.userId}>${ana.athleteId}@null`]);
  });

  it('moves a link to another club the coach and athlete share', async () => {
    const coach = await signUp('coach', ['COACH']);
    const ana = await signUp('ana', ['ATHLETE']);
    const a = await clubs.create(coach.userId, { name: 'A' });
    const b = await clubs.create(coach.userId, { name: 'B' });
    for (const clubId of [a.clubId, b.clubId]) {
      const { athlete } = await joinLinks.getLinks(coach.userId, clubId);
      await joinLinks.accept(ana.userId, athlete.token);
    }
    expect(await links()).toEqual([
      `${coach.userId}>${ana.athleteId}@${a.clubId}`,
    ]);

    await clubs.removeMember(ana.userId, a.clubId, ana.userId);
    expect(await links()).toEqual([
      `${coach.userId}>${ana.athleteId}@${b.clubId}`,
    ]);

    await clubs.delete(coach.userId, b.clubId);
    expect(await links()).toEqual([]);
  });

  it('takes an athlete out of the groups of a coach who no longer coaches them', async () => {
    const { clubId, coach, ana } = await setUpClub();
    const mine = await groups.create(coach.userId, { name: 'Mine' });
    await groups.addAthletes(coach.userId, mine.athleteGroupId, [
      ana.athleteId,
    ]);

    await clubs.removeMember(ana.userId, clubId, ana.userId);
    const [group] = await groups.list(coach.userId);
    expect(group.athleteIds).toEqual([]);
  });

  it('only lets a group hold athletes it may hold', async () => {
    const { clubId, owner, ana } = await setUpClub();
    const stranger = await signUp('stranger', ['ATHLETE']);
    const club = await groups.create(owner.userId, { name: 'Club', clubId });
    const own = await groups.create(owner.userId, { name: 'Own' });

    await expect(
      groups.addAthletes(owner.userId, club.athleteGroupId, [
        stranger.athleteId,
      ]),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      groups.addAthletes(owner.userId, own.athleteGroupId, [
        stranger.athleteId,
      ]),
    ).rejects.toBeInstanceOf(BadRequestException);
    // The owner coaches Ana through the club: their own group may hold her
    await groups.addAthletes(owner.userId, own.athleteGroupId, [ana.athleteId]);
    await expect(
      groups.create(owner.userId, {
        name: 'Too deep',
        parentId: (
          await groups.create(owner.userId, {
            name: 'Sub',
            parentId: own.athleteGroupId,
          })
        ).athleteGroupId,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('keeps a demo athlete out of clubs and groups', async () => {
    const { clubId, owner, athlete } = await setUpClub();
    // A demo the owner added, linked to them as their own athlete
    const demo = await prisma.user.create({
      data: {
        email: 'demo-x@demo.invalid',
        password: '',
        firstName: 'Alex',
        lastName: '(demo)',
        demoOwnerId: owner.userId,
        athlete: { create: {} },
      },
      select: { userId: true, athlete: { select: { athleteId: true } } },
    });
    const demoAthleteId = demo.athlete!.athleteId;
    await prisma.coachAthlete.create({
      data: { userId: owner.userId, athleteId: demoAthleteId },
    });
    const own = await groups.create(owner.userId, { name: 'Own' });
    const refused = { response: { code: DEMO_ATHLETE_NOT_ALLOWED } };

    await expect(
      groups.addAthletes(owner.userId, own.athleteGroupId, [demoAthleteId]),
    ).rejects.toMatchObject({ status: 400, ...refused });
    await expect(
      joinLinks.accept(demo.userId, athlete.token),
    ).rejects.toMatchObject({ status: 403, ...refused });
    await expect(
      invitations.invite(owner.userId, clubId, {
        role: 'ATHLETE',
        people: [{ email: 'demo-x@demo.invalid' }],
      }),
    ).rejects.toMatchObject({ status: 400, ...refused });
    expect(
      await prisma.athleteGroupMember.count({
        where: { athleteId: demoAthleteId },
      }),
    ).toBe(0);
    expect(
      await prisma.clubMember.count({ where: { userId: demo.userId } }),
    ).toBe(0);
    expect(await prisma.clubInvitation.count()).toBe(0);
  });

  it('lets only the owner manage admins, and never the owner', async () => {
    const { clubId, owner, coach, ana } = await setUpClub();
    await clubs.updateMemberRole(owner.userId, clubId, coach.userId, 'ADMIN');

    await expect(
      clubs.updateMemberRole(coach.userId, clubId, owner.userId, 'COACH'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      clubs.updateMemberRole(coach.userId, clubId, ana.userId, 'ADMIN'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      clubs.removeMember(owner.userId, clubId, owner.userId),
    ).rejects.toBeInstanceOf(BadRequestException);
    // An admin still runs the athletes
    await clubs.removeMember(coach.userId, clubId, ana.userId);
    expect(
      await prisma.coachAthlete.count({ where: { athleteId: ana.athleteId } }),
    ).toBe(0);
  });

  it('never makes an athlete of a staff member: they join as one themselves', async () => {
    const { clubId, owner, coach, athlete } = await setUpClub();
    await expect(
      clubs.updateMemberRole(owner.userId, clubId, coach.userId, 'ATHLETE'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(
      await prisma.coachAthlete.count({
        where: { athleteId: coach.athleteId },
      }),
    ).toBe(0);

    await clubs.removeMember(coach.userId, clubId, coach.userId);
    await joinLinks.accept(coach.userId, athlete.token);
    expect(
      await prisma.coachAthlete.count({
        where: { athleteId: coach.athleteId },
      }),
    ).toBe(1);
  });

  it('announces the coaching that ended, whichever way it did', async () => {
    const announced = jest.fn();
    const events = { emit: announced } as never;
    const live = new ClubService(prisma, undefined, undefined, events);
    const liveGroups = new AthleteGroupService(prisma, undefined, events);
    const pairsOf = () => announced.mock.lastCall?.[1].payload.pairs;
    const { clubId, owner, coach, ana, ben, staff } = await setUpClub();

    // A link they made themselves outlives the club: nothing ended
    await prisma.coachAthlete.updateMany({
      where: { userId: coach.userId, athleteId: ben.athleteId },
      data: { clubId: null },
    });
    await live.removeMember(ben.userId, clubId, ben.userId);
    expect(pairsOf()).toEqual([
      { userId: owner.userId, athleteId: ben.athleteId },
    ]);

    const assistant = await signUp('assistant', ['ATHLETE']);
    await joinLinks.accept(assistant.userId, staff.token);
    await live.updateMemberRole(
      owner.userId,
      clubId,
      assistant.userId,
      'ASSISTANT',
    );
    const assisted = { userId: assistant.userId, athleteId: ana.athleteId };
    expect(pairsOf()).toEqual([assisted]);
    const group = await groups.create(owner.userId, { name: 'Track', clubId });
    await groups.addAthletes(owner.userId, group.athleteGroupId, [
      ana.athleteId,
    ]);
    await groups.setStaff(owner.userId, group.athleteGroupId, [
      assistant.userId,
    ]);
    await liveGroups.setStaff(owner.userId, group.athleteGroupId, []);
    expect(pairsOf()).toEqual([assisted]);

    await live.unfollow(coach.userId, clubId, ana.athleteId);
    expect(pairsOf()).toEqual([
      { userId: coach.userId, athleteId: ana.athleteId },
    ]);
    await live.delete(owner.userId, clubId);
    expect(pairsOf()).toEqual([
      { userId: owner.userId, athleteId: ana.athleteId },
    ]);
  });

  describe('arriving in a club', () => {
    it('invites a list once each, into its groups, and the invitation joins once', async () => {
      const { clubId, owner, ana } = await setUpClub();
      emit.mockClear();
      const result = await invitations.invite(owner.userId, clubId, {
        role: 'ATHLETE',
        people: [
          { email: 'zoe@example.com', firstName: 'Zoe', group: 'Juniors' },
          { email: 'zoe@example.com', firstName: 'Zoe' },
          { email: 'ana@example.com' },
          { email: 'max@example.com', group: 'juniors' },
        ],
      });
      expect(result).toEqual({
        invited: 2,
        skipped: [
          { email: 'zoe@example.com', reason: 'DUPLICATE' },
          { email: 'ana@example.com', reason: 'MEMBER' },
        ],
        groupsCreated: ['Juniors'],
      });
      expect(emit).toHaveBeenCalledTimes(2);
      // Invited again: skipped
      const again = await invitations.invite(owner.userId, clubId, {
        role: 'ATHLETE',
        people: [{ email: 'max@example.com' }],
      });
      expect(again.skipped).toEqual([
        { email: 'max@example.com', reason: 'INVITED' },
      ]);

      // Zoe signs up and opens her link
      const zoe = await signUp('zoe', ['ATHLETE']);
      const { token } = await prisma.clubInvitation.findFirstOrThrow({
        where: { email: 'zoe@example.com' },
      });
      expect((await joinLinks.getPublicInfo(token)).role).toBe('ATHLETE');
      await joinLinks.accept(zoe.userId, token);
      const [juniors] = await groups.list(owner.userId, clubId);
      expect(juniors.athleteIds).toEqual([zoe.athleteId]);
      // Used once
      const other = await signUp('other', ['ATHLETE']);
      await expect(
        joinLinks.accept(other.userId, token),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(
        (await invitations.listPending(owner.userId, clubId)).map(
          (invitation) => invitation.email,
        ),
      ).toEqual(['max@example.com']);
      // Only admins invite
      await expect(
        invitations.listPending(ana.userId, clubId),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('lands athletes of the link in its group, and stops it once expired', async () => {
      const { clubId, owner } = await setUpClub();
      const track = await groups.create(owner.userId, {
        name: 'Track',
        clubId,
      });
      const links = await joinLinks.updateLinks(owner.userId, clubId, {
        athleteGroupId: track.athleteGroupId,
      });
      expect(links.athlete.code).toMatch(/^[A-Z0-9]{8}$/);

      // The code opens the same link
      const zoe = await signUp('zoe', ['ATHLETE']);
      const { token } = await joinLinks.resolveCode(links.athlete.code);
      expect(token).toBe(links.athlete.token);
      await joinLinks.accept(zoe.userId, token);
      const [group] = await groups.list(owner.userId, clubId);
      expect(group.athleteIds).toContain(zoe.athleteId);

      await joinLinks.updateLinks(owner.userId, clubId, {
        athleteExpiresAt: new Date(Date.now() - 1000),
      });
      await expect(joinLinks.getPublicInfo(token)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      await expect(
        joinLinks.resolveCode(links.athlete.code),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('rotates the code with the athlete link', async () => {
      const { clubId, owner } = await setUpClub();
      const before = await joinLinks.getLinks(owner.userId, clubId);
      const after = await joinLinks.rotate(owner.userId, clubId, 'athlete');
      expect(after.athlete.code).not.toBe(before.athlete.code);
      await expect(
        joinLinks.resolveCode(before.athlete.code),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('when the owner deletes their account', () => {
    const deleteAccount = (userId: number) =>
      new AccountDeletionService(prisma, {
        cancelSubscriptionNow: jest.fn(),
      } as unknown as StripeService).deleteAccount(userId);

    it('hands the club to its admin', async () => {
      const { clubId, owner, coach, ana } = await setUpClub();
      await clubs.updateMemberRole(owner.userId, clubId, coach.userId, 'ADMIN');

      await deleteAccount(owner.userId);
      const club = await clubs.get(coach.userId, clubId);
      expect(club.role).toBe('OWNER');
      expect(await links()).toContain(
        `${coach.userId}>${ana.athleteId}@${clubId}`,
      );
    });

    it('deletes a club without an admin, keeping own links', async () => {
      const { clubId, owner, coach, ana } = await setUpClub();
      await prisma.coachAthlete.updateMany({
        where: { userId: coach.userId, athleteId: ana.athleteId },
        data: { clubId: null },
      });

      await deleteAccount(owner.userId);
      expect(await prisma.club.count({ where: { clubId } })).toBe(0);
      expect(await links()).toEqual([`${coach.userId}>${ana.athleteId}@null`]);
    });
  });
  describe('individual follow-up, on an instance that sells subscriptions', () => {
    /** The services as the hosted instance runs them */
    const selling = () => {
      billing.billingEnabled = true;
      return {
        clubs: new ClubService(prisma, undefined, billing as StripeService),
        groups: new AthleteGroupService(prisma, billing as StripeService),
      };
    };
    const admitted = jest.fn(async () => {});

    beforeEach(() => admitted.mockClear());

    it('opens no athlete calendar on joining: each coach follows whom they choose', async () => {
      const owner = await signUp('owner', ['ATHLETE', 'COACH']);
      const ana = await signUp('ana', ['ATHLETE']);
      const ben = await signUp('ben', ['ATHLETE']);
      const { clubs: sold } = selling();
      const { clubId } = await sold.create(owner.userId, { name: 'Club' });
      const { athlete } = await joinLinks.getLinks(owner.userId, clubId);
      await joinLinks.accept(ana.userId, athlete.token);
      await joinLinks.accept(ben.userId, athlete.token);
      expect(await links()).toEqual([]);

      const seen = await sold.get(owner.userId, clubId);
      expect(
        seen.members.filter((m) => m.role === 'ATHLETE').map((m) => m.follow),
      ).toEqual(['none', 'none']);

      // Following checks the coach's limit first, then links the pair
      await sold.follow(owner.userId, clubId, ana.athleteId, admitted);
      expect(admitted).toHaveBeenCalledTimes(1);
      expect(await links()).toEqual([
        `${owner.userId}>${ana.athleteId}@${clubId}`,
      ]);
      // Again: nothing to do, nothing to count
      await sold.follow(owner.userId, clubId, ana.athleteId, admitted);
      expect(admitted).toHaveBeenCalledTimes(1);

      await sold.unfollow(owner.userId, clubId, ana.athleteId);
      expect(await links()).toEqual([]);
    });

    it('refuses what the limit refuses, and links nothing', async () => {
      const { clubId, owner, ana } = await setUpClub();
      await prisma.coachAthlete.deleteMany({});
      const { clubs: sold } = selling();
      const refused = new Error('ATHLETE_LIMIT_REACHED');
      await expect(
        sold.follow(owner.userId, clubId, ana.athleteId, async () => {
          throw refused;
        }),
      ).rejects.toBe(refused);
      expect(await links()).toEqual([]);
    });

    it('keeps the links a club made before, as long as the club allows them', async () => {
      const { clubId, owner, coach, ana, ben } = await setUpClub();
      expect(await links()).toHaveLength(4);
      const { clubs: sold } = selling();
      // A change of the club no longer creates links, but removes none it allows
      await sold.updateMemberRole(owner.userId, clubId, coach.userId, 'ADMIN');
      expect(await links()).toHaveLength(4);
      expect(
        (await sold.get(owner.userId, clubId)).members
          .filter((m) => m.role === 'ATHLETE')
          .map((m) => m.follow),
      ).toEqual(['club', 'club']);
      // Taken out of the club, an athlete leaves its coaches' follow-up
      await sold.removeMember(owner.userId, clubId, ben.userId);
      expect(await links()).toEqual([
        `${owner.userId}>${ana.athleteId}@${clubId}`,
        `${coach.userId}>${ana.athleteId}@${clubId}`,
      ]);
    });

    it("leaves a coach's own link alone when they stop following through the club", async () => {
      const { clubId, owner, ana } = await setUpClub();
      await prisma.coachAthlete.updateMany({
        where: { userId: owner.userId, athleteId: ana.athleteId },
        data: { clubId: null },
      });
      const { clubs: sold } = selling();
      const seen = await sold.get(owner.userId, clubId);
      expect(seen.members.find((m) => m.userId === ana.userId)?.follow).toBe(
        'own',
      );
      await sold.unfollow(owner.userId, clubId, ana.athleteId);
      expect(await links()).toContain(`${owner.userId}>${ana.athleteId}@null`);
    });

    it('lets an assistant follow the athletes of their groups only', async () => {
      const { clubId, owner, ana, ben, staff } = await setUpClub();
      const assistant = await signUp('assistant', ['ATHLETE']);
      await joinLinks.accept(assistant.userId, staff.token);
      const { clubs: sold, groups: soldGroups } = selling();
      await sold.updateMemberRole(
        owner.userId,
        clubId,
        assistant.userId,
        'ASSISTANT',
      );
      const track = await soldGroups.create(owner.userId, {
        name: 'Track',
        clubId,
      });
      await soldGroups.addAthletes(owner.userId, track.athleteGroupId, [
        ana.athleteId,
      ]);
      await soldGroups.setStaff(owner.userId, track.athleteGroupId, [
        assistant.userId,
      ]);

      // Entrusted with Ana's group: sees her, not followed yet
      const seen = await sold.get(assistant.userId, clubId);
      expect(seen.members.find((m) => m.userId === ana.userId)?.follow).toBe(
        'none',
      );
      expect(seen.members.map((m) => m.userId)).not.toContain(ben.userId);

      await sold.follow(assistant.userId, clubId, ana.athleteId, admitted);
      await expect(
        sold.follow(assistant.userId, clubId, ben.athleteId, admitted),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(admitted).toHaveBeenCalledTimes(1);
    });
  });

  describe('member limits, on an instance that sells subscriptions', () => {
    /** A club with its owner and a number of athlete members */
    const clubOf = async (athletes: number) => {
      const owner = await signUp('owner', ['COACH']);
      const { clubId } = await clubs.create(owner.userId, { name: 'Club' });
      for (let i = 0; i < athletes; i++) {
        const member = await signUp(`member${i}`, ['ATHLETE']);
        await prisma.clubMember.create({
          data: { clubId, userId: member.userId, role: 'ATHLETE' },
        });
      }
      const tokens = await joinLinks.getLinks(owner.userId, clubId);
      billing.billingEnabled = true;
      return { clubId, owner, ...tokens };
    };
    const athletesOf = (clubId: number) =>
      prisma.clubMember.count({ where: { clubId, role: 'ATHLETE' } });

    it('takes the thirtieth athlete of a free club and refuses the next', async () => {
      const { clubId, athlete } = await clubOf(29);
      const last = await signUp('last', ['ATHLETE']);
      const late = await signUp('late', ['ATHLETE']);

      expect(
        (await joinLinks.getPublicInfo(athlete.token)).acceptsMembers,
      ).toBe(true);
      await joinLinks.accept(last.userId, athlete.token);
      expect(await athletesOf(clubId)).toBe(30);

      expect(
        (await joinLinks.getPublicInfo(athlete.token)).acceptsMembers,
      ).toBe(false);
      await expect(
        joinLinks.accept(late.userId, athlete.token),
      ).rejects.toMatchObject({ response: { code: 'CLUB_CLOSED' } });
      expect(await athletesOf(clubId)).toBe(30);
      // A member opening the link again is still welcome
      expect(
        (await joinLinks.accept(last.userId, athlete.token)).alreadyMember,
      ).toBe(true);
    });

    it('refuses an invitation sent before the club was full, and keeps it for later', async () => {
      const { clubId, owner } = await clubOf(28);
      await invitations.invite(owner.userId, clubId, {
        role: 'ATHLETE',
        people: [{ email: 'invited@example.com' }],
      });
      const { token } = await prisma.clubInvitation.findFirstOrThrow({
        where: { clubId, email: 'invited@example.com' },
      });
      // Two athletes take the last places through the link meanwhile
      const filler = await signUp('filler', ['ATHLETE']);
      await prisma.clubMember.create({
        data: { clubId, userId: filler.userId, role: 'ATHLETE' },
      });
      const last = await signUp('lastplace', ['ATHLETE']);
      await prisma.clubMember.create({
        data: { clubId, userId: last.userId, role: 'ATHLETE' },
      });
      const invited = await signUp('invited', ['ATHLETE']);

      await expect(
        joinLinks.accept(invited.userId, token),
      ).rejects.toMatchObject({ response: { code: 'CLUB_CLOSED' } });
      expect(await athletesOf(clubId)).toBe(30);
      // Not used up: it works once the club has room again
      expect(
        await prisma.clubInvitation.findFirstOrThrow({ where: { token } }),
      ).toMatchObject({ acceptedAt: null });
      await prisma.clubMember.deleteMany({ where: { userId: filler.userId } });
      await joinLinks.accept(invited.userId, token);
      expect(await athletesOf(clubId)).toBe(30);
    });

    it('gives the last place to one of two athletes joining together', async () => {
      const { clubId, athlete } = await clubOf(29);
      const [a, b] = [
        await signUp('a', ['ATHLETE']),
        await signUp('b', ['ATHLETE']),
      ];
      const results = await Promise.allSettled([
        joinLinks.accept(a.userId, athlete.token),
        joinLinks.accept(b.userId, athlete.token),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(await athletesOf(clubId)).toBe(30);
    });

    it('counts the staff apart: three people, the owner included', async () => {
      const { clubId, staff, athlete } = await clubOf(0);
      const [second, third, fourth] = [
        await signUp('second', ['COACH']),
        await signUp('third', ['COACH']),
        await signUp('fourth', ['COACH']),
      ];
      await joinLinks.accept(second.userId, staff.token);
      await joinLinks.accept(third.userId, staff.token);
      await expect(
        joinLinks.accept(fourth.userId, staff.token),
      ).rejects.toMatchObject({ response: { code: 'CLUB_CLOSED' } });
      // A full staff does not stop athletes from joining
      await joinLinks.accept(fourth.userId, athlete.token);
      expect(await features.clubCapacity(clubId)).toEqual({
        plan: 'free',
        athletes: 1,
        maxAthletes: 30,
        staff: 3,
        maxStaff: 3,
      });
      // ...nor may an athlete be promoted into a full staff
      await expect(
        features.assertRoleChangeHasRoom(clubId, fourth.userId, 'COACH'),
      ).rejects.toMatchObject({
        response: {
          code: 'CLUB_MEMBER_LIMIT_REACHED',
          kind: 'staff',
          limit: 3,
        },
      });
      // A change within the staff adds nobody
      await expect(
        features.assertRoleChangeHasRoom(clubId, second.userId, 'ADMIN'),
      ).resolves.toBeUndefined();
    });

    it('never closes a club already over the limit: everyone stays, only newcomers wait', async () => {
      const { clubId, athlete } = await clubOf(34);
      const late = await signUp('late', ['ATHLETE']);
      await expect(
        joinLinks.accept(late.userId, athlete.token),
      ).rejects.toMatchObject({ response: { code: 'CLUB_CLOSED' } });
      expect(await athletesOf(clubId)).toBe(34);
    });

    it('takes more with the Club plan, for as long as it runs', async () => {
      const { clubId, athlete } = await clubOf(30);
      const [a, b] = [
        await signUp('a', ['ATHLETE']),
        await signUp('b', ['ATHLETE']),
      ];
      await prisma.clubSubscription.create({
        data: {
          clubId,
          status: 'active',
          currentPeriodEnd: new Date(Date.now() + 86_400_000),
        },
      });
      await joinLinks.accept(a.userId, athlete.token);
      expect(await features.clubCapacity(clubId)).toMatchObject({
        plan: 'club',
        athletes: 31,
        maxAthletes: 150,
        maxStaff: null,
      });

      // Granted until a day that has passed: the free limits again
      await prisma.clubSubscription.update({
        where: { clubId },
        data: { currentPeriodEnd: new Date(Date.now() - 86_400_000) },
      });
      await expect(
        joinLinks.accept(b.userId, athlete.token),
      ).rejects.toMatchObject({ response: { code: 'CLUB_CLOSED' } });
      expect(await athletesOf(clubId)).toBe(31);
    });

    it('deletes the Club plan with its club', async () => {
      const { clubId, owner } = await clubOf(1);
      await prisma.clubSubscription.create({ data: { clubId } });
      await clubs.delete(owner.userId, clubId);
      expect(await prisma.clubSubscription.count()).toBe(0);
    });
  });
});
