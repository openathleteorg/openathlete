import Stripe from 'stripe';

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';

import {
  ClubPlanOffer,
  ClubRole,
  ClubSubscription,
  SubscriptionStatus,
} from '@openathlete/database';
import {
  ApiEnvSchemaType,
  CLUB_PLAN_ACTIVE_ERROR,
  CLUB_PLAN_PRICE_CENTS,
  ClubDetailDto,
  ClubPlanCheckoutDto,
  EmailLanguage,
  OFFERS,
  ORGANISATION_COMMITMENT_MONTHS,
  ORGANISATION_TIERS,
  Offer,
  OrganisationChangeDto,
  organisationPriceOf,
} from '@openathlete/shared';

import { SendEmailEvent } from 'src/events';
import {
  AnalyticsService,
  stableUuid,
} from 'src/modules/analytics/analytics.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { clubPlanRuns } from './club-plan-runs';
import { CLUB_KINDS, StripeService } from './stripe.service';
import { SubscriptionService } from './subscription.service';

/** How often a club's subscription is paid */
function subscriptionInterval(subscription: Stripe.Subscription) {
  return subscription.items?.data?.[0]?.price?.recurring?.interval === 'month'
    ? ('month' as const)
    : ('year' as const);
}

/** A plan Stripe has ended: nothing left to manage, and it can be bought again */
const ENDED: SubscriptionStatus[] = [
  SubscriptionStatus.canceled,
  SubscriptionStatus.incomplete_expired,
];

/** A plan bought online that Stripe still runs, paid or waiting to be */
function runsOnStripe(plan: ClubSubscription | null): boolean {
  return (
    plan !== null &&
    plan.stripeSubscriptionId !== null &&
    !ENDED.includes(plan.status)
  );
}

/**
 * The end of the commitment of a plan that started at `start`: its next
 * anniversary after `now`. The commitment renews by year, like the plan.
 */
export function commitmentEnd(start: Date, now: Date): Date {
  const end = new Date(start);
  while (end <= now) {
    end.setUTCMonth(end.getUTCMonth() + ORGANISATION_COMMITMENT_MONTHS);
  }
  return end;
}

/** What the price of a club's Stripe subscription buys */
function planOfStripe(subscription: Stripe.Subscription, now: Date) {
  const organisation = organisationPriceOf(
    subscription.items?.data?.[0]?.price?.lookup_key,
  );
  if (!organisation) {
    return {
      offer: ClubPlanOffer.CLUB,
      athleteLimit: null,
      commitmentEndsAt: null,
    };
  }
  return {
    offer: ClubPlanOffer.ORGANISATION,
    athleteLimit: organisation.tier.maxAthletes,
    commitmentEndsAt:
      organisation.billing === 'monthly'
        ? commitmentEnd(new Date(subscription.start_date * 1000), now)
        : null,
  };
}

/**
 * The Club plan of a club, paid online: one year, renewed each year, by
 * the club and for the club. It lives beside the club (`club_subscription`),
 * never on the subscription of the member who pays, and follows the club
 * when its owner changes.
 */
@Injectable()
export class ClubPlanService {
  private readonly logger = new Logger(ClubPlanService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeService,
    private readonly subscriptions: SubscriptionService,
    private readonly config: ConfigService<ApiEnvSchemaType, true>,
    @Optional() private readonly events?: EventEmitter2,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {}

  /**
   * The plan as the owner manages it; null for anyone else, and on an
   * instance that sells nothing.
   */
  async billingOf(
    clubId: number,
    role: ClubRole | null | undefined,
  ): Promise<ClubDetailDto['billing']> {
    if (!this.stripe.billingEnabled || role !== ClubRole.OWNER) return null;
    const plan = await this.prisma.clubSubscription.findUnique({
      where: { clubId },
    });
    const online = runsOnStripe(plan);
    const shown =
      plan !== null && (online || clubPlanRuns(plan, new Date())) ? plan : null;
    return {
      purchasable: this.stripe.sellsClubPlan,
      online,
      currentPeriodEnd: shown?.currentPeriodEnd ?? null,
      cancelAtPeriodEnd: shown?.cancelAtPeriodEnd ?? false,
      pastDue:
        online &&
        (plan?.status === SubscriptionStatus.past_due ||
          plan?.status === SubscriptionStatus.unpaid),
      organisationPurchasable: this.stripe.sellsOrganisation,
      commitmentEndsAt: shown?.commitmentEndsAt ?? null,
    };
  }

  /** The Stripe payment page of the plan, for the club's owner */
  async checkout(
    userId: number,
    clubId: number,
    dto: ClubPlanCheckoutDto,
  ): Promise<{ url: string }> {
    this.assertBilling();
    const club = await this.ownedClub(userId, clubId);
    const plan = await this.prisma.clubSubscription.findUnique({
      where: { clubId },
    });
    // Already paid for, online or by bank transfer: nothing to buy twice
    if (runsOnStripe(plan) || (plan && clubPlanRuns(plan, new Date()))) {
      throw new ConflictException(CLUB_PLAN_ACTIVE_ERROR);
    }
    // Unless the payment page itself asks for the terms
    if (!dto.acceptTerms && !this.stripe.termsAtCheckout) {
      throw new BadRequestException('TERMS_NOT_ACCEPTED');
    }
    const organisation = dto.organisation;
    if (organisation)
      await this.assertTierFits(clubId, organisation.maxAthletes);
    const priceId = organisation
      ? await this.stripe.organisationPriceId(
          organisation.maxAthletes,
          organisation.billing,
        )
      : await this.stripe.clubPlanPriceId();
    const owner = await this.prisma.user.findUniqueOrThrow({
      where: { userId },
      select: { email: true, language: true },
    });
    const customerId = await this.stripe.getOrCreateClubCustomer({
      clubId,
      name: club.name,
      stripeCustomerId: plan?.stripeCustomerId,
      email: owner.email,
    });
    const session = await this.stripe.createClubCheckoutSession(
      clubId,
      customerId,
      priceId,
      userId,
      dto.successUrl,
      dto.cancelUrl,
      owner.language as EmailLanguage,
      organisation,
    );
    if (!session.url) {
      throw new ServiceUnavailableException('CLUB_PLAN_UNAVAILABLE');
    }
    await this.analytics?.send(
      userId,
      'club_plan_checkout_started',
      organisation
        ? {
            club_id: clubId,
            offer: Offer.ORGANISATION,
            tier: organisation.maxAthletes,
            billing: organisation.billing,
            currency: organisation.currency,
          }
        : { club_id: clubId, amount_cents: CLUB_PLAN_PRICE_CENTS },
    );
    return { url: session.url };
  }

  /**
   * Moves a plan paid online to an Organisation tier: from the Club plan,
   * up when the club is full, or down as long as the tier takes its
   * athletes. Prorated at once; the currency stays the one it is paid in.
   */
  async changeOrganisation(
    userId: number,
    clubId: number,
    dto: OrganisationChangeDto,
  ): Promise<void> {
    const plan = await this.onlinePlan(userId, clubId);
    if (!dto.acceptTerms && !this.stripe.termsAtCheckout) {
      throw new BadRequestException('TERMS_NOT_ACCEPTED');
    }
    await this.assertTierFits(clubId, dto.maxAthletes);
    const priceId = await this.stripe.organisationPriceId(
      dto.maxAthletes,
      dto.billing,
    );
    const updated = await this.stripe.changeClubPlanPrice(
      plan.stripeSubscriptionId as string,
      priceId,
      Boolean(dto.acceptTerms),
    );
    await this.saveFromStripe(updated);
    await this.analytics?.send(userId, 'organisation_changed', {
      club_id: clubId,
      tier: dto.maxAthletes,
      billing: dto.billing,
      from_offer: plan.offer,
      from_tier: plan.athleteLimit,
    });
  }

  /**
   * A tier of the table that takes the club's athletes as they are: a
   * smaller one would leave the club over its limit from the first day.
   */
  private async assertTierFits(
    clubId: number,
    maxAthletes: number,
  ): Promise<void> {
    if (!ORGANISATION_TIERS.some((tier) => tier.maxAthletes === maxAthletes)) {
      throw new BadRequestException('UNKNOWN_TIER');
    }
    const athletes = await this.prisma.clubMember.count({
      where: { clubId, role: ClubRole.ATHLETE },
    });
    if (athletes > maxAthletes) {
      throw new BadRequestException('TIER_TOO_SMALL');
    }
  }

  /**
   * Stripe's own pages for the club: invoices, payment method and billing
   * details. Changing tier or cancelling stays in the app.
   */
  async portal(
    userId: number,
    clubId: number,
    returnUrl: string,
  ): Promise<{ url: string }> {
    this.assertBilling();
    await this.ownedClub(userId, clubId);
    const plan = await this.prisma.clubSubscription.findUnique({
      where: { clubId },
    });
    if (!plan?.stripeCustomerId) {
      throw new NotFoundException('NO_CLUB_PLAN');
    }
    const session = await this.stripe.createCustomerPortalSession(
      plan.stripeCustomerId,
      returnUrl,
      await this.stripe.clubPortalConfigurationId(),
    );
    return { url: session.url };
  }

  /**
   * Stops the renewal: the plan runs to the end of the period paid for, or
   * of the year an Organisation paid monthly committed to, and the club
   * then goes back to the free limits, keeping every member.
   */
  async cancel(userId: number, clubId: number): Promise<void> {
    const plan = await this.onlinePlan(userId, clubId);
    const subscriptionId = plan.stripeSubscriptionId as string;
    const updated =
      plan.commitmentEndsAt && plan.commitmentEndsAt > new Date()
        ? await this.stripe.cancelSubscriptionAt(
            subscriptionId,
            plan.commitmentEndsAt,
          )
        : await this.stripe.cancelSubscriptionAtPeriodEnd(subscriptionId);
    await this.saveFromStripe(updated);
    await this.analytics?.send(userId, 'club_plan_cancel_scheduled', {
      club_id: clubId,
    });
  }

  /** Lets the plan renew again, before the year paid for is over */
  async resume(userId: number, clubId: number): Promise<void> {
    const plan = await this.onlinePlan(userId, clubId);
    const updated = await this.stripe.resumeSubscription(
      plan.stripeSubscriptionId as string,
      true,
    );
    await this.saveFromStripe(updated);
    await this.analytics?.send(userId, 'club_plan_cancel_reverted', {
      club_id: clubId,
    });
  }

  /**
   * Before a club is deleted: its plan stops being billed at once. Throws
   * when Stripe fails, so that the club is kept rather than left paying
   * for nothing.
   */
  async stopBilling(clubId: number): Promise<void> {
    const plan = await this.prisma.clubSubscription.findUnique({
      where: { clubId },
    });
    if (!this.stripe.billingEnabled || !runsOnStripe(plan)) return;
    await this.stripe.cancelSubscriptionNow(
      plan?.stripeSubscriptionId as string,
    );
  }

  /**
   * The club has a new owner: the invoices of its plan now go to them. Not
   * worth failing a transfer for, so a Stripe error is only logged.
   */
  async ownerChanged(clubId: number, email: string): Promise<void> {
    if (!this.stripe.billingEnabled) return;
    const plan = await this.prisma.clubSubscription.findUnique({
      where: { clubId },
    });
    if (!plan?.stripeCustomerId) return;
    try {
      await this.stripe.updateClubCustomer(plan.stripeCustomerId, { email });
    } catch (error) {
      this.logger.error(
        `Could not move the Stripe customer of club ${clubId} to its new owner: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Whether a Stripe subscription is a club's plan, not a user's */
  async isClubPlan(subscription: Stripe.Subscription): Promise<boolean> {
    const { kind, club_id: clubId } = subscription.metadata ?? {};
    if ((kind && CLUB_KINDS.includes(kind)) || clubId) return true;
    const plan = await this.prisma.clubSubscription.findUnique({
      where: { stripeSubscriptionId: subscription.id },
      select: { clubId: true },
    });
    return plan !== null;
  }

  /**
   * Saves what Stripe says of a club's plan. Tells whether the plan
   * started or ended with it, for the events; null when the club is gone.
   */
  async saveFromStripe(subscription: Stripe.Subscription): Promise<{
    clubId: number;
    started: boolean;
    ended: boolean;
    saved?: ClubSubscription;
  } | null> {
    const known = await this.prisma.clubSubscription.findUnique({
      where: { stripeSubscriptionId: subscription.id },
    });
    const clubId = known?.clubId ?? Number(subscription.metadata?.club_id);
    if (!Number.isInteger(clubId) || clubId <= 0) {
      this.logger.error(`Stripe subscription ${subscription.id} names no club`);
      return null;
    }
    const before =
      known ??
      (await this.prisma.clubSubscription.findUnique({ where: { clubId } }));
    const fields = this.subscriptions.timelineOfStripe(subscription);
    // News of an earlier plan, heard after the club paid for another one
    if (
      before &&
      before.stripeSubscriptionId !== subscription.id &&
      runsOnStripe(before)
    ) {
      return { clubId, started: false, ended: false };
    }
    const club = await this.prisma.club.findUnique({
      where: { clubId },
      select: { clubId: true },
    });
    if (!club) {
      this.logger.warn(
        `Stripe subscription ${subscription.id} is for club ${clubId}, which no longer exists`,
      );
      return null;
    }
    const customer = subscription.customer;
    const now = new Date();
    // An end set on a date (an Organisation's commitment) is when it stops
    const cancelAt = subscription.cancel_at
      ? new Date(subscription.cancel_at * 1000)
      : null;
    const data = {
      ...fields,
      ...planOfStripe(subscription, now),
      ...(cancelAt && { cancelAtPeriodEnd: true, currentPeriodEnd: cancelAt }),
      stripeSubscriptionId: subscription.id,
      stripeCustomerId: typeof customer === 'string' ? customer : customer.id,
    };
    const saved = await this.prisma.clubSubscription.upsert({
      where: { clubId },
      create: { clubId, ...data },
      update: data,
    });
    const ran = before ? clubPlanRuns(before, now) : false;
    const runs = clubPlanRuns(saved, now);
    return { clubId, started: !ran && runs, ended: ran && !runs, saved };
  }

  /** The payment page was completed: the club is on the Club plan */
  async checkoutCompleted(
    session: Stripe.Checkout.Session,
    eventId: string,
    /** When Stripe saw the checkout complete, in seconds */
    eventCreated: number,
  ): Promise<void> {
    const subscriptionId =
      typeof session.subscription === 'string'
        ? session.subscription
        : session.subscription?.id;
    const subscription = subscriptionId
      ? await this.stripe.getSubscription(subscriptionId)
      : null;
    if (!subscription) {
      this.logger.error(`Club checkout ${session.id} has no subscription`);
      return;
    }
    const saved = await this.saveFromStripe(subscription);
    if (!saved) return;

    if (session.consent?.terms_of_service === 'accepted') {
      await this.stripe.recordTermsAcceptance(
        subscription.id,
        new Date(eventCreated * 1000),
      );
    }
    // Stripe tells of a session more than once (a debit that settles later)
    if (!saved.started) return;

    const club = await this.prisma.club.findUnique({
      where: { clubId: saved.clubId },
      select: {
        name: true,
        members: {
          where: { role: ClubRole.OWNER },
          select: {
            user: { select: { userId: true, email: true, firstName: true } },
          },
        },
      },
    });
    const owner = club?.members[0]?.user;
    const payer = Number(session.metadata?.user_id) || owner?.userId;
    const organisation = saved.saved?.offer === ClubPlanOffer.ORGANISATION;
    const athleteLimit = organisation
      ? saved.saved?.athleteLimit
      : OFFERS[Offer.CLUB].maxClubAthletes;
    this.logger.log(
      `${organisation ? 'Organisation' : 'Club plan'} started for club ${saved.clubId}`,
    );
    if (payer) {
      this.analytics?.send(
        payer,
        'club_plan_started',
        {
          club_id: saved.clubId,
          offer: organisation ? Offer.ORGANISATION : Offer.CLUB,
          ...(organisation && { tier: athleteLimit ?? null }),
          amount_cents: session.amount_total ?? CLUB_PLAN_PRICE_CENTS,
          currency: session.currency ?? 'eur',
        },
        { uuid: stableUuid(`club_plan_started:${eventId}`) },
      );
    }
    if (club && owner?.email) {
      const appUrl = this.config.get('APP_URL').replace(/\/$/, '');
      this.events?.emit(
        SendEmailEvent.SLUG,
        new SendEmailEvent({
          type: 'subscription-confirmation',
          to: owner.email,
          params: {
            name: owner.firstName || undefined,
            subscription_settings_url: `${appUrl}/dashboard/settings?tab=clubs&club=${saved.clubId}`,
            amount_cents: session.amount_total ?? CLUB_PLAN_PRICE_CENTS,
            currency: session.currency ?? 'eur',
            interval: subscriptionInterval(subscription),
            offer: organisation ? 'ORGANISATION' : 'CLUB',
            club_name: club.name,
            athlete_limit: athleteLimit ?? undefined,
          },
        }),
      );
    }
  }

  /** A plan of the club changed in Stripe: renewal, failed payment, end */
  async subscriptionChanged(
    subscription: Stripe.Subscription,
    eventId: string,
  ): Promise<void> {
    const saved = await this.saveFromStripe(
      await this.keepCommitment(subscription),
    );
    if (!saved?.ended) return;
    const owner = await this.prisma.clubMember.findFirst({
      where: { clubId: saved.clubId, role: ClubRole.OWNER },
      select: { userId: true },
    });
    if (owner) {
      this.analytics?.send(
        owner.userId,
        'club_plan_ended',
        { club_id: saved.clubId, status: subscription.status },
        { uuid: stableUuid(`club_plan_ended:${eventId}`) },
      );
    }
  }

  /**
   * An Organisation paid monthly is committed for a year. A cancellation
   * that would end it sooner, made outside the app (Stripe's Dashboard or
   * default portal), is moved to the end of the commitment, as the app's
   * own cancel does. Once moved, the plan ends on that date: the event of
   * the change does not move it again. Ending it at once stays possible.
   */
  private async keepCommitment(
    subscription: Stripe.Subscription,
  ): Promise<Stripe.Subscription> {
    if (ENDED.includes(subscription.status as SubscriptionStatus)) {
      return subscription;
    }
    const { commitmentEndsAt } = planOfStripe(subscription, new Date());
    const { currentPeriodEnd } =
      this.subscriptions.timelineOfStripe(subscription);
    const endsAt = subscription.cancel_at
      ? new Date(subscription.cancel_at * 1000)
      : subscription.cancel_at_period_end
        ? currentPeriodEnd
        : null;
    if (!commitmentEndsAt || !endsAt || endsAt >= commitmentEndsAt) {
      return subscription;
    }
    this.logger.warn(
      `Organisation ${subscription.id} was set to end on ${endsAt.toISOString()}, before its commitment: moved to ${commitmentEndsAt.toISOString()}`,
    );
    return this.stripe.cancelSubscriptionAt(subscription.id, commitmentEndsAt);
  }

  private assertBilling(): void {
    if (!this.stripe.billingEnabled) {
      throw new ServiceUnavailableException(
        'Billing is not configured on this instance',
      );
    }
  }

  /** The club, for its owner: a 404 outside it, a 403 for another member */
  private async ownedClub(userId: number, clubId: number) {
    const member = await this.prisma.clubMember.findUnique({
      where: { clubId_userId: { clubId, userId } },
      select: { role: true, club: { select: { clubId: true, name: true } } },
    });
    if (!member) throw new NotFoundException('Club not found');
    if (member.role !== ClubRole.OWNER) {
      throw new ForbiddenException('Only the owner manages the plan of a club');
    }
    return member.club;
  }

  /** The plan of the club that Stripe runs, for its owner */
  private async onlinePlan(
    userId: number,
    clubId: number,
  ): Promise<ClubSubscription> {
    this.assertBilling();
    await this.ownedClub(userId, clubId);
    const plan = await this.prisma.clubSubscription.findUnique({
      where: { clubId },
    });
    if (!plan || !runsOnStripe(plan)) {
      throw new NotFoundException('NO_CLUB_PLAN');
    }
    return plan;
  }
}
