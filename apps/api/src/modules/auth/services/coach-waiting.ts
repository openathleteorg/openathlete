import {
  InvitationStatus,
  Prisma,
  SubscriptionStatus,
} from '@openathlete/database';
import {
  BillingInterval,
  COACH_TRIAL_DAYS,
  FREE_PLAN_MAX_ATHLETES,
  OFFERS,
  Offer,
  tierPrices,
} from '@openathlete/shared';

import { SendEmailEvent } from 'src/events';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

/** Serializes the answers kept for one coach */
const HOLD_LOCK_CLASS = 72471;

/**
 * An athlete answered their coach (invitation accepted, join link used)
 * while the coach had no room left. Their answer is not lost: it becomes a
 * request to the coach, marked as waiting for room, which is accepted on
 * its own once the coach's plan has room (CoachInvitationService), or by
 * the coach like any other request.
 *
 * Answers whether the coach is to be told: not when this athlete already
 * waits, nor when the coach refused them before, so that answering again
 * and again sends the coach nothing.
 */
export async function holdForCoach(
  tx: Prisma.TransactionClient,
  coachUserId: number,
  athleteUserId: number,
): Promise<boolean> {
  // One answer at a time per coach: a double submit holds once
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${HOLD_LOCK_CLASS}::int, ${coachUserId}::int)`;
  const before = await tx.coachInvitation.findMany({
    where: { athleteUserId, coachUserId, awaitingCapacity: true },
    select: { status: true },
  });
  if (before.some((held) => held.status === InvitationStatus.PENDING)) {
    return false;
  }
  const coach = await tx.user.findUniqueOrThrow({
    where: { userId: coachUserId },
    select: { email: true },
  });
  const email = coach.email.toLowerCase();
  // A request the athlete had already sent this coach waits the same way
  const marked = await tx.coachInvitation.updateMany({
    where: {
      athleteUserId,
      status: InvitationStatus.PENDING,
      OR: [{ coachUserId }, { coachUserId: null, email }],
    },
    data: { awaitingCapacity: true, coachUserId, token: null },
  });
  if (marked.count > 0) return before.length === 0;
  await tx.coachInvitation.create({
    data: {
      email,
      athleteUserId,
      coachUserId,
      status: InvitationStatus.PENDING,
      awaitingCapacity: true,
    },
  });
  return before.length === 0;
}

/**
 * The two are linked, by whatever way: a request that waited for room has
 * its answer, and must not show as waiting any more.
 */
export async function settleWaiting(
  tx: Prisma.TransactionClient,
  coachUserId: number,
  athleteUserId: number,
): Promise<void> {
  await tx.coachInvitation.updateMany({
    where: {
      coachUserId,
      athleteUserId,
      awaitingCapacity: true,
      status: InvitationStatus.PENDING,
    },
    data: { status: InvitationStatus.ACCEPTED },
  });
}

/** Athletes a coach is told about as they join: the first ones */
const ANNOUNCED_ATHLETES = 3;

/**
 * The word to a coach that an athlete just joined, with their calendar: the
 * moment to plan a first session. For the first athletes only, so that a
 * group joining through one link does not fill the coach's inbox; null past
 * them.
 */
export async function athleteJoinedEmail(
  prisma: PrismaService,
  appUrl: string,
  coachUserId: number,
  athleteId: number,
): Promise<SendEmailEvent<'athlete-joined'> | null> {
  const [coach, athlete, athletes] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { userId: coachUserId },
      select: { email: true },
    }),
    prisma.athlete.findUniqueOrThrow({
      where: { athleteId },
      select: { user: { select: { firstName: true, lastName: true } } },
    }),
    prisma.coachAthlete.count({
      where: { userId: coachUserId, athlete: { user: { demoOwnerId: null } } },
    }),
  ]);
  if (athletes > ANNOUNCED_ATHLETES) return null;
  const app = appUrl.replace(/\/$/, '');
  return new SendEmailEvent({
    type: 'athlete-joined',
    to: coach.email,
    params: {
      athleteName: `${athlete.user.firstName} ${athlete.user.lastName}`.trim(),
      url: `${app}/dashboard/calendar/${athleteId}?source=athlete_joined_email`,
      inviteUrl: `${app}/dashboard/coach?open=invite&source=athlete_joined_email`,
    },
  });
}

/** The word to the coach that an athlete waits for room, and how to make it */
export async function athleteWaitingEmail(
  prisma: PrismaService,
  appUrl: string,
  coachUserId: number,
  athleteUserId: number,
): Promise<SendEmailEvent<'athlete-waiting'>> {
  const [coach, athlete, subscription, athletes] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { userId: coachUserId },
      select: { email: true },
    }),
    prisma.user.findUniqueOrThrow({
      where: { userId: athleteUserId },
      select: { firstName: true, lastName: true },
    }),
    prisma.subscription.findUnique({
      where: { userId: coachUserId },
      select: {
        coachTrialUsedAt: true,
        status: true,
        stripeSubscriptionId: true,
      },
    }),
    prisma.coachAthlete.count({ where: { userId: coachUserId } }),
  ]);
  // Someone past the free limit already has a plan, and knows its price
  const onFreeLimit = athletes <= FREE_PLAN_MAX_ATHLETES;
  // A subscription that runs changes plan at once, prorated: only a first
  // checkout starts with days without a charge
  const changesPlan =
    Boolean(subscription?.stripeSubscriptionId) &&
    (subscription?.status === SubscriptionStatus.active ||
      subscription?.status === SubscriptionStatus.trialing);
  return new SendEmailEvent({
    type: 'athlete-waiting',
    to: coach.email,
    params: {
      athleteName: `${athlete.firstName} ${athlete.lastName}`.trim(),
      url: `${appUrl.replace(/\/$/, '')}/dashboard/settings?tab=subscription&source=athlete_waiting_email`,
      coach: onFreeLimit
        ? {
            freeAthletes: FREE_PLAN_MAX_ATHLETES,
            coachAthletes: OFFERS[Offer.COACH].maxCoachedAthletes ?? 0,
            monthCents: tierPrices(Offer.COACH, BillingInterval.MONTH)[0] ?? 0,
            yearCents: tierPrices(Offer.COACH, BillingInterval.YEAR)[0] ?? 0,
            freeDays:
              subscription?.coachTrialUsedAt || changesPlan
                ? null
                : COACH_TRIAL_DAYS,
          }
        : null,
    },
  });
}
