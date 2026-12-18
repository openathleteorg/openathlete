import {
  ClubPlanOffer,
  ClubSubscription,
  Prisma,
  SubscriptionStatus,
} from '@openathlete/database';

import type { PrismaService } from 'src/modules/prisma/services/prisma.service';

/**
 * Whether a Club plan runs: Stripe says so by its status; a plan granted
 * by hand (bank transfer) runs until its date.
 */
export function clubPlanRuns(
  plan: Pick<
    ClubSubscription,
    'status' | 'currentPeriodEnd' | 'stripeSubscriptionId'
  >,
  now: Date,
): boolean {
  const running =
    plan.status === SubscriptionStatus.active ||
    plan.status === SubscriptionStatus.trialing;
  if (!running) return false;
  if (plan.stripeSubscriptionId) return true;
  return plan.currentPeriodEnd === null || plan.currentPeriodEnd > now;
}

/**
 * The links a coach's limit counts: every one, on their own or through a
 * club, except those of a club whose Organisation runs, which pays for them.
 */
export async function countedLinksOf(
  client: Pick<PrismaService, 'clubSubscription'>,
  userId: number,
  now = new Date(),
): Promise<Prisma.CoachAthleteWhereInput> {
  const organisations = await client.clubSubscription.findMany({
    where: {
      offer: ClubPlanOffer.ORGANISATION,
      club: { coachAthletes: { some: { userId } } },
    },
  });
  const paid = organisations
    .filter((plan) => clubPlanRuns(plan, now))
    .map((plan) => plan.clubId);
  if (paid.length === 0) return { userId };
  return { userId, OR: [{ clubId: null }, { clubId: { notIn: paid } }] };
}
