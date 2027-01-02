import { EventEmitter2 } from '@nestjs/event-emitter';

import { ClubRole, CoachAthleteOrigin, Prisma } from '@openathlete/database';
import { CLUB_COACH_ROLES, CLUB_STAFF_ROLES } from '@openathlete/shared';

import { CoachingEndedEvent } from 'src/events';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

type Tx = Prisma.TransactionClient;

/**
 * Serializes every change of club access: a sync reads several clubs (see
 * relinkFromAnotherClub), so two syncs at once could both decide to create,
 * or both to drop, the same link.
 */
const CLUB_ACCESS_LOCK = 72471;

/**
 * Takes the lock until the transaction ends. Taking it again in the same
 * transaction is free, so callers can hold it across a check-then-write.
 */
export async function lockClubAccess(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CLUB_ACCESS_LOCK}::int, 0)`;
}

export type CoachingPair = { userId: number; athleteId: number };

/**
 * Runs a change that may end coaching links. The pairs it adds to `ended`
 * are announced once the change is committed, never before.
 */
export async function endingCoaching<T>(
  prisma: PrismaService,
  events: EventEmitter2 | undefined,
  change: (tx: Tx, ended: CoachingPair[]) => Promise<T>,
): Promise<T> {
  const ended: CoachingPair[] = [];
  const result = await prisma.$transaction((tx) => change(tx, ended));
  events?.emit(
    CoachingEndedEvent.SLUG,
    new CoachingEndedEvent({ pairs: ended }),
  );
  return result;
}

const pairKey = (pair: CoachingPair) => `${pair.userId}:${pair.athleteId}`;

/**
 * Who the staff of a club coaches, as (staff user, athlete) pairs: OWNER,
 * ADMIN and COACH coach every athlete of the club, an ASSISTANT only the
 * athletes of the groups entrusted to them and of their sub-groups.
 */
export async function clubCoachingPairs(
  tx: Tx,
  clubId: number,
): Promise<Map<string, CoachingPair>> {
  const members = await tx.clubMember.findMany({
    where: { clubId },
    select: {
      userId: true,
      role: true,
      user: { select: { athlete: { select: { athleteId: true } } } },
    },
  });

  const athletes = new Map<number, number>(); // athleteId -> userId
  for (const member of members) {
    const athleteId = member.user.athlete?.athleteId;
    if (member.role === ClubRole.ATHLETE && athleteId) {
      athletes.set(athleteId, member.userId);
    }
  }

  const pairs = new Map<string, CoachingPair>();
  const add = (userId: number, athleteId: number) => {
    // Nobody coaches themselves
    if (athletes.get(athleteId) === userId) return;
    const pair = { userId, athleteId };
    pairs.set(pairKey(pair), pair);
  };

  for (const member of members) {
    if (!CLUB_COACH_ROLES.includes(member.role)) continue;
    for (const athleteId of athletes.keys()) add(member.userId, athleteId);
  }

  const assistants = new Set(
    members
      .filter((member) => member.role === ClubRole.ASSISTANT)
      .map((member) => member.userId),
  );
  if (assistants.size > 0) {
    const groups = await tx.athleteGroup.findMany({
      where: { clubId },
      select: {
        athleteGroupId: true,
        parentId: true,
        members: { select: { athleteId: true } },
        staff: { select: { userId: true } },
      },
    });
    const childrenOf = new Map<number, typeof groups>();
    for (const group of groups) {
      if (group.parentId === null) continue;
      childrenOf.set(group.parentId, [
        ...(childrenOf.get(group.parentId) ?? []),
        group,
      ]);
    }
    for (const group of groups) {
      const entrusted = group.staff
        .map((staff) => staff.userId)
        .filter((userId) => assistants.has(userId));
      if (entrusted.length === 0) continue;
      const athleteIds = [
        group,
        ...(childrenOf.get(group.athleteGroupId) ?? []),
      ]
        .flatMap((g) => g.members.map((member) => member.athleteId))
        .filter((athleteId) => athletes.has(athleteId));
      for (const userId of entrusted) {
        for (const athleteId of athleteIds) add(userId, athleteId);
      }
    }
  }

  return pairs;
}

/**
 * After a club drops a link, another club the coach and athlete share may
 * still grant it: the link then moves to that club instead of disappearing.
 */
async function relinkFromAnotherClub(
  tx: Tx,
  pair: CoachingPair,
  excludeClubId: number,
): Promise<boolean> {
  const athlete = await tx.athlete.findUnique({
    where: { athleteId: pair.athleteId },
    select: { userId: true },
  });
  if (!athlete) return false;

  const clubs = await tx.club.findMany({
    where: {
      clubId: { not: excludeClubId },
      AND: [
        {
          members: {
            some: { userId: athlete.userId, role: ClubRole.ATHLETE },
          },
        },
        {
          members: {
            some: { userId: pair.userId, role: { in: [...CLUB_STAFF_ROLES] } },
          },
        },
      ],
    },
    select: { clubId: true },
    orderBy: { clubId: 'asc' },
  });
  for (const { clubId } of clubs) {
    const pairs = await clubCoachingPairs(tx, clubId);
    if (pairs.has(pairKey(pair))) {
      await tx.coachAthlete.create({
        data: { ...pair, clubId, origin: CoachAthleteOrigin.CLUB },
      });
      return true;
    }
  }
  return false;
}

/**
 * A coach who no longer coaches an athlete at all takes the athlete out of
 * their own groups, as when they part ways directly, and loses the menstrual
 * cycle data shared with them and the access of their AI assistants: should
 * they come back, they start with nothing. Returns the pairs that did end, for
 * endingCoaching.
 */
export async function cleanUpEndedCoaching(
  tx: Tx,
  pairs: CoachingPair[],
): Promise<CoachingPair[]> {
  const ended: CoachingPair[] = [];
  for (const pair of pairs) {
    const stillLinked = await tx.coachAthlete.findFirst({
      where: pair,
      select: { coachAthleteId: true },
    });
    if (stillLinked) continue;
    ended.push(pair);
    await tx.athleteGroupMember.deleteMany({
      where: {
        athleteId: pair.athleteId,
        group: { ownerUserId: pair.userId },
      },
    });
    await tx.menstrualShare.deleteMany({
      where: { athleteId: pair.athleteId, coachUserId: pair.userId },
    });
    await tx.mcpCoachAccess.deleteMany({
      where: { athleteId: pair.athleteId, coachUserId: pair.userId },
    });
  }
  return ended;
}

/**
 * Makes the club's coach_athlete links match its members, roles and groups:
 * removes those it no longer allows. A club allows its staff to follow its
 * athletes individually, and a coach chooses whom (followClubAthlete): each
 * one counts in the coach's own limit, so a club is no way around it. Where
 * nothing is sold (`followAll`), nothing is counted either: the club links
 * every pair it allows, as it always did. A pair the coach and athlete
 * already linked on their own, or through another club, keeps that link:
 * there is never more than one link per pair. Returns the pairs whose
 * coaching ended, for endingCoaching.
 */
export async function syncClubAccess(
  tx: Tx,
  clubId: number,
  followAll: boolean,
): Promise<CoachingPair[]> {
  await lockClubAccess(tx);

  const wanted = await clubCoachingPairs(tx, clubId);
  const current = await tx.coachAthlete.findMany({
    where: { clubId },
    select: { coachAthleteId: true, userId: true, athleteId: true },
  });
  const currentKeys = new Set(current.map(pairKey));

  let ended: CoachingPair[] = [];
  const stale = current.filter((link) => !wanted.has(pairKey(link)));
  if (stale.length > 0) {
    await tx.coachAthlete.deleteMany({
      where: {
        coachAthleteId: { in: stale.map((link) => link.coachAthleteId) },
      },
    });
    const dropped: CoachingPair[] = [];
    for (const link of stale) {
      const pair = { userId: link.userId, athleteId: link.athleteId };
      if (!(await relinkFromAnotherClub(tx, pair, clubId))) dropped.push(pair);
    }
    ended = await cleanUpEndedCoaching(tx, dropped);
  }

  if (!followAll) return ended;
  const missing = [...wanted.values()].filter(
    (pair) => !currentKeys.has(pairKey(pair)),
  );
  if (missing.length === 0) return ended;
  const linked = await tx.coachAthlete.findMany({
    where: { OR: missing },
    select: { userId: true, athleteId: true },
  });
  const linkedKeys = new Set(linked.map(pairKey));
  const toCreate = missing.filter((pair) => !linkedKeys.has(pairKey(pair)));
  if (toCreate.length > 0) {
    await tx.coachAthlete.createMany({
      data: toCreate.map((pair) => ({
        ...pair,
        clubId,
        origin: CoachAthleteOrigin.CLUB,
      })),
    });
  }
  return ended;
}

/**
 * Removes every club link of a club, moving those another club still grants.
 * Run before deleting the club, whose cascade would otherwise drop them all.
 */
export async function dissolveClubAccess(
  tx: Tx,
  clubId: number,
): Promise<CoachingPair[]> {
  await tx.clubMember.deleteMany({ where: { clubId } });
  // Nobody is left to link: only removals happen
  return syncClubAccess(tx, clubId, false);
}

/** How a coach follows an athlete of the club individually */
export type ClubFollow = 'club' | 'own' | 'none';

/**
 * Whether `userId` follows each athlete the club lets them follow: through
 * this club ('club', which they can stop here), on their own or through
 * another club ('own'), or not yet ('none'). Athletes the club does not let
 * them follow are absent.
 */
export async function clubFollows(
  tx: Tx,
  clubId: number,
  userId: number,
): Promise<Map<number, ClubFollow>> {
  const allowed = [...(await clubCoachingPairs(tx, clubId)).values()].filter(
    (pair) => pair.userId === userId,
  );
  const links = await tx.coachAthlete.findMany({
    where: { userId, athleteId: { in: allowed.map((pair) => pair.athleteId) } },
    select: { athleteId: true, clubId: true },
  });
  const linked = new Map(links.map((link) => [link.athleteId, link.clubId]));
  return new Map(
    allowed.map((pair): [number, ClubFollow] => {
      if (!linked.has(pair.athleteId)) return [pair.athleteId, 'none'];
      return [
        pair.athleteId,
        linked.get(pair.athleteId) === clubId ? 'club' : 'own',
      ];
    }),
  );
}

/**
 * Lets a coach of the club follow one of its athletes individually: their
 * calendar, metrics and messages. Refused for a pair the club does not
 * allow; nothing to do when the pair is already linked.
 */
export async function followClubAthlete(
  tx: Tx,
  clubId: number,
  pair: CoachingPair,
): Promise<'followed' | 'already'> {
  await lockClubAccess(tx);
  if (!(await clubCoachingPairs(tx, clubId)).has(pairKey(pair))) {
    throw new ClubFollowRefused();
  }
  const existing = await tx.coachAthlete.findFirst({
    where: pair,
    select: { coachAthleteId: true },
  });
  if (existing) return 'already';
  await tx.coachAthlete.create({
    data: { ...pair, clubId, origin: CoachAthleteOrigin.CLUB },
  });
  return 'followed';
}

/**
 * Stops following an athlete through the club. A link the coach and athlete
 * made themselves is not the club's to remove, and stays.
 */
export async function unfollowClubAthlete(
  tx: Tx,
  clubId: number,
  pair: CoachingPair,
): Promise<CoachingPair[]> {
  await lockClubAccess(tx);
  const removed = await tx.coachAthlete.deleteMany({
    where: { ...pair, clubId },
  });
  return removed.count > 0 ? cleanUpEndedCoaching(tx, [pair]) : [];
}

/** The club does not let this coach follow this athlete */
export class ClubFollowRefused extends Error {}

/**
 * Links a coach and an athlete who chose each other (invitation): a link a
 * club made becomes their own, so it outlives the club, and no second row
 * is created next to it. `origin` says who invited whom, for a new link.
 */
export async function linkCoachAndAthlete(
  tx: Tx,
  pair: CoachingPair,
  origin: CoachAthleteOrigin,
): Promise<void> {
  const existing = await tx.coachAthlete.findFirst({
    where: pair,
    orderBy: { clubId: { sort: 'asc', nulls: 'first' } },
    select: { coachAthleteId: true, clubId: true },
  });
  if (!existing) {
    await tx.coachAthlete.create({ data: { ...pair, origin } });
  } else if (existing.clubId !== null) {
    await tx.coachAthlete.update({
      where: { coachAthleteId: existing.coachAthleteId },
      data: { clubId: null },
    });
  }
}
