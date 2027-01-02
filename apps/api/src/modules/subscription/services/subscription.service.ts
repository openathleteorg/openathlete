import {
  AutoRenewStatus,
  JWSRenewalInfoDecodedPayload,
  JWSTransactionDecodedPayload,
} from '@apple/app-store-server-library';
import { randomUUID } from 'node:crypto';
import Stripe from 'stripe';

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

import {
  BillingProvider,
  Prisma,
  BillingInterval as PrismaBillingInterval,
  SubscriptionPlan as PrismaSubscriptionPlan,
  Subscription,
  SubscriptionStatus,
} from '@openathlete/database';
import {
  ATHLETE_LIMIT_REACHED_ERROR,
  BillingInterval,
  CurrentSubscriptionDto,
  Offer,
  OfferEntitlements,
  SubscriptionPlan,
  WEB_OFFERS,
  WebOffer,
  appleSupporterProduct,
  effectiveEntitlements,
  googleSupporterProduct,
  stripePricesOf,
} from '@openathlete/shared';

import { REAL_ATHLETE_LINK } from 'src/common/utils/demo-athlete';
import { CoachCapacityEvent, StoreStillRenewsEvent } from 'src/events';

import { PrismaService } from '../../prisma/services/prisma.service';
import { GoogleSubscriptionPurchase } from '../google/google-play.service';
import { countedLinksOf } from './club-plan-runs';
import { oncePeriodEnd, oncePeriodEndAfterRefund } from './once-payment';
import { StripeService } from './stripe.service';

/**
 * The state of an App Store subscription, from its latest transaction and,
 * when known, its renewal info. Access lasts until the paid period ends, or
 * until the end of Apple's billing grace period; a refund revokes it at once.
 */
export function appleSubscriptionFields(
  transaction: JWSTransactionDecodedPayload,
  renewalInfo: JWSRenewalInfoDecodedPayload | null,
  now: Date,
) {
  const product = appleSupporterProduct(transaction.productId ?? '');
  if (!product || !transaction.originalTransactionId) {
    throw new BadRequestException('UNKNOWN_APPLE_PRODUCT');
  }
  const date = (ms: number | undefined) =>
    ms !== undefined ? new Date(ms) : null;
  const expires = date(transaction.expiresDate);
  const graceEnd = date(renewalInfo?.gracePeriodExpiresDate);
  const periodEnd =
    graceEnd && (!expires || graceEnd > expires) ? graceEnd : expires;
  const revoked = transaction.revocationDate !== undefined;
  const entitled = !revoked && periodEnd !== null && periodEnd > now;

  return {
    plan: PrismaSubscriptionPlan.SUPPORTER,
    provider: BillingProvider.apple,
    billingInterval:
      product.interval === BillingInterval.YEAR
        ? PrismaBillingInterval.year
        : PrismaBillingInterval.month,
    // Apple charges its nearest price point; the tier is what it stands for
    amountCents: product.amountCents,
    currency: 'eur',
    status: entitled ? SubscriptionStatus.active : SubscriptionStatus.canceled,
    currentPeriodStart: date(transaction.purchaseDate),
    currentPeriodEnd: periodEnd,
    trialEnd: null,
    appleOriginalTransactionId: transaction.originalTransactionId,
    // Only renewal info tells whether the subscription renews
    ...(renewalInfo && {
      cancelAtPeriodEnd: renewalInfo.autoRenewStatus === AutoRenewStatus.OFF,
    }),
  };
}

export const OFFER_OF_PLAN: Record<PrismaSubscriptionPlan, Offer> = {
  [PrismaSubscriptionPlan.FREE]: Offer.FREE,
  [PrismaSubscriptionPlan.SUPPORTER]: Offer.SUPPORTER,
  [PrismaSubscriptionPlan.COACH]: Offer.COACH,
  [PrismaSubscriptionPlan.COACH_PRO]: Offer.COACH_PRO,
};

/** The plans someone pays for: all give the Supporter perks */
export const PAID_PRISMA_PLANS: PrismaSubscriptionPlan[] = [
  PrismaSubscriptionPlan.SUPPORTER,
  PrismaSubscriptionPlan.COACH,
  PrismaSubscriptionPlan.COACH_PRO,
];

/** The plans sold on the web only: no store can bill them */
const COACH_PRISMA_PLANS: PrismaSubscriptionPlan[] = [
  PrismaSubscriptionPlan.COACH,
  PrismaSubscriptionPlan.COACH_PRO,
];

export const PLAN_OF_OFFER: Record<WebOffer, PrismaSubscriptionPlan> = {
  [Offer.SUPPORTER]: PrismaSubscriptionPlan.SUPPORTER,
  [Offer.COACH]: PrismaSubscriptionPlan.COACH,
  [Offer.COACH_PRO]: PrismaSubscriptionPlan.COACH_PRO,
};

/**
 * The plan a Stripe price sells, from its lookup key (coach_1200_month).
 * A price without one of ours is Supporter: the prices from before the
 * lookup keys, and the old prices founders still pay.
 */
export function planOfStripePrice(
  lookupKey: string | null | undefined,
): PrismaSubscriptionPlan {
  const offer = WEB_OFFERS.find((candidate) =>
    stripePricesOf(candidate).some((price) => price.lookupKey === lookupKey),
  );
  return PLAN_OF_OFFER[offer ?? Offer.SUPPORTER];
}

/** Serializes letting a coach take one more athlete, and starting a trial */
/**
 * What a Stripe subscription costs while its promotion code applies:
 * `discountAmountCents` and the day it stops. Nothing changes when Stripe
 * named the discount without its coupon (read it again in full), and both
 * clear when no discount applies any more.
 */
export function discountOf(
  stripeSubscription: Stripe.Subscription,
  amountCents: number | null,
): Partial<{
  discountAmountCents: number | null;
  discountEndsAt: Date | null;
}> {
  const discounts = stripeSubscription.discounts ?? [];
  if (discounts.some((discount) => typeof discount === 'string')) return {};
  const discount = (discounts as Stripe.Discount[]).find(
    (item) => typeof item.source?.coupon === 'object' && item.source.coupon,
  );
  const coupon = discount?.source?.coupon as Stripe.Coupon | undefined;
  if (!discount || !coupon || amountCents === null) {
    return { discountAmountCents: null, discountEndsAt: null };
  }
  const discounted =
    coupon.percent_off != null
      ? Math.round((amountCents * (100 - coupon.percent_off)) / 100)
      : coupon.amount_off != null
        ? Math.max(0, amountCents - coupon.amount_off)
        : amountCents;
  return {
    discountAmountCents: discounted,
    discountEndsAt: discount.end ? new Date(discount.end * 1000) : null,
  };
}

const COACH_TRIAL_LOCK = 7_306;

/**
 * Athletes joining a coach together queue on the lock: they wait for their
 * turn rather than fail on Prisma's two seconds.
 */
const ADMISSION_TRANSACTION = { maxWait: 10_000, timeout: 15_000 };

/** The refusal the apps turn into the Coach offer, or a word to the athlete */
export function athleteLimitReached(limit: number): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    code: ATHLETE_LIMIT_REACHED_ERROR,
    limit,
    // The apps installed before the code existed read this sentence
    message:
      'Coach has reached the maximum number of athletes for their subscription plan',
  });
}

/** Whether an error is the refusal of one more athlete */
export function isAthleteLimitReached(error: unknown): boolean {
  if (!(error instanceof BadRequestException)) return false;
  const body = error.getResponse();
  return (
    typeof body === 'object' &&
    body !== null &&
    'code' in body &&
    body.code === ATHLETE_LIMIT_REACHED_ERROR
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** States of a Google Play subscription that give its benefits */
const GOOGLE_ENTITLED_STATES = [
  'SUBSCRIPTION_STATE_ACTIVE',
  // The payment failed and Google is retrying: access is kept meanwhile
  'SUBSCRIPTION_STATE_IN_GRACE_PERIOD',
  // Cancelled by the user: paid until the period ends
  'SUBSCRIPTION_STATE_CANCELED',
];

/**
 * The state of a Google Play subscription, from the purchase as the Android
 * Publisher API returns it. Access lasts until the paid period ends, grace
 * period included (Google moves the expiry itself); on hold, paused, expired
 * or revoked, it stops. A purchase still pending has paid nothing.
 */
export function googleSubscriptionFields(
  purchaseToken: string,
  purchase: GoogleSubscriptionPurchase,
  now: Date,
) {
  const [line] = purchase.lineItems ?? [];
  const product = googleSupporterProduct(
    line?.productId ?? '',
    line?.offerDetails?.basePlanId ?? '',
  );
  if (!product) {
    throw new BadRequestException('UNKNOWN_GOOGLE_PRODUCT');
  }
  const date = (value: string | undefined) => {
    const parsed = value ? new Date(value) : null;
    return parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;
  };
  const periodEnd = date(line?.expiryTime);
  const state = purchase.subscriptionState ?? '';
  const entitled =
    GOOGLE_ENTITLED_STATES.includes(state) &&
    periodEnd !== null &&
    periodEnd > now;

  return {
    plan: PrismaSubscriptionPlan.SUPPORTER,
    provider: BillingProvider.google,
    billingInterval:
      product.interval === BillingInterval.YEAR
        ? PrismaBillingInterval.year
        : PrismaBillingInterval.month,
    // Google charges the price of the base plan; the tier is what it stands for
    amountCents: product.amountCents,
    currency: 'eur',
    status: entitled
      ? SubscriptionStatus.active
      : state === 'SUBSCRIPTION_STATE_ON_HOLD'
        ? SubscriptionStatus.past_due
        : state === 'SUBSCRIPTION_STATE_PENDING'
          ? SubscriptionStatus.incomplete
          : SubscriptionStatus.canceled,
    currentPeriodStart: date(purchase.startTime),
    currentPeriodEnd: periodEnd,
    trialEnd: null,
    cancelAtPeriodEnd:
      state === 'SUBSCRIPTION_STATE_CANCELED' ||
      line?.autoRenewingPlan?.autoRenewEnabled === false,
    googlePurchaseToken: purchaseToken,
    googleOrderId:
      line?.latestSuccessfulOrderId ?? purchase.latestOrderId ?? null,
  };
}

export class SubscriptionUserMissingError extends Error {
  constructor(public readonly userId: number) {
    super(`User ${userId} does not exist`);
    this.name = 'SubscriptionUserMissingError';
  }
}

/** Namespace of the advisory lock that puts a user's one-time payments in line */
const ONCE_PAYMENT_LOCK = 7_302;

/** Statuses after which a subscription is over for good, founder's included */
const ENDED_STATUSES: SubscriptionStatus[] = [
  SubscriptionStatus.canceled,
  SubscriptionStatus.incomplete_expired,
];

/**
 * A founder stays one for as long as the subscription they had runs: it
 * ends with it, and a new subscription (another Stripe id or App Store
 * original transaction) is one at today's prices.
 */
export function keepsFounder(
  existing: Pick<
    Subscription,
    'isFounder' | 'stripeSubscriptionId' | 'appleOriginalTransactionId'
  > | null,
  next: {
    status: SubscriptionStatus;
    stripeSubscriptionId?: string | null;
    appleOriginalTransactionId?: string | null;
    /** A purchase on Google Play: founders subscribed before it was sold */
    googlePurchaseToken?: string;
  },
): boolean {
  if (!existing?.isFounder || ENDED_STATUSES.includes(next.status)) {
    return false;
  }
  if (next.googlePurchaseToken !== undefined) return false;
  if (
    next.stripeSubscriptionId !== undefined &&
    next.stripeSubscriptionId !== existing.stripeSubscriptionId
  ) {
    return false;
  }
  if (
    next.appleOriginalTransactionId !== undefined &&
    next.appleOriginalTransactionId !== existing.appleOriginalTransactionId
  ) {
    return false;
  }
  return true;
}

/**
 * The rights an earlier subscription keeps while it runs: a founder's, and
 * the coaching rights Supporter gave before Coach went on sale. Both end
 * with the subscription, and a new one starts without them.
 */
export function keepsEarlierRights(
  existing: Pick<
    Subscription,
    | 'isFounder'
    | 'legacyCoaching'
    | 'stripeSubscriptionId'
    | 'appleOriginalTransactionId'
  > | null,
  next: Parameters<typeof keepsFounder>[1],
): { isFounder: boolean; legacyCoaching: boolean } {
  return {
    isFounder: keepsFounder(existing, next),
    // The same rule, on its own flag
    legacyCoaching: keepsFounder(
      existing && { ...existing, isFounder: existing.legacyCoaching },
      next,
    ),
  };
}

@Injectable()
export class SubscriptionService {
  private readonly logger = new Logger(SubscriptionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stripeService: StripeService,
    @Optional() private readonly eventEmitter?: EventEmitter2,
  ) {}

  /**
   * A Coach plan uses the account's free period for good, whether it
   * started with days without a charge or was paid at once: cancelling and
   * coming back gives no free days. Nothing to announce: the coach chose it.
   */
  private startsFreePeriod(
    existing: Pick<Subscription, 'coachTrialUsedAt'> | null,
    fields: { plan: PrismaSubscriptionPlan; status: SubscriptionStatus },
    now = new Date(),
  ): { coachTrialUsedAt?: Date; coachTrialSeenAt?: Date } {
    if (!this.givesCoachPlan(fields) || existing?.coachTrialUsedAt) return {};
    return { coachTrialUsedAt: now, coachTrialSeenAt: now };
  }

  /** Whether Stripe says a Coach plan runs: paid, or in its free days */
  private givesCoachPlan(fields: {
    plan: PrismaSubscriptionPlan;
    status: SubscriptionStatus;
  }): boolean {
    return (
      COACH_PRISMA_PLANS.includes(fields.plan) &&
      (fields.status === SubscriptionStatus.active ||
        fields.status === SubscriptionStatus.trialing)
    );
  }

  /** A plan may have made room for the athletes waiting for their coach */
  private tellOfCapacity(subscription: Subscription): Subscription {
    if (this.isEntitled(subscription)) {
      this.eventEmitter?.emit(
        CoachCapacityEvent.SLUG,
        new CoachCapacityEvent({ userId: subscription.userId }),
      );
    }
    return subscription;
  }

  /**
   * People whose paid subscription is running, whatever the plan and the
   * store: all of them support the project.
   */
  async countSupporters(now = new Date()): Promise<number> {
    return this.prisma.subscription.count({
      where: {
        plan: { in: PAID_PRISMA_PLANS },
        status: {
          in: [SubscriptionStatus.active, SubscriptionStatus.trialing],
        },
        // A one-time payment ends with its months, before its status says so
        NOT: {
          billingInterval: PrismaBillingInterval.once,
          currentPeriodEnd: { lte: now },
        },
      },
    });
  }

  /** Shows or hides the user on the Supporter wall; an empty name: the first name */
  async updateSupporterWall(
    userId: number,
    { show, name }: { show: boolean; name?: string | null },
  ): Promise<Subscription> {
    await this.getOrCreateSubscription(userId);
    return this.prisma.subscription.update({
      where: { userId },
      data: {
        showOnSupporterWall: show,
        // Absent: keep the name chosen before
        ...(name !== undefined && { wallName: name?.trim() || null }),
      },
    });
  }

  async updateSupporterBadge(
    userId: number,
    show: boolean,
  ): Promise<Subscription> {
    await this.getOrCreateSubscription(userId);
    return this.prisma.subscription.update({
      where: { userId },
      data: { showSupporterBadge: show },
    });
  }

  /**
   * Which of these users show the Supporter badge to the viewer: running
   * Supporters who kept it on, among the people the viewer sees in the app
   * (their coaches and athletes, club mates, conversation partners), so the
   * endpoint cannot be used to probe anyone's subscription.
   */
  async supporterBadges(
    viewerId: number,
    userIds: number[],
  ): Promise<number[]> {
    if (userIds.length === 0) return [];
    const known = await this.usersSeenBy(viewerId, userIds);
    const subscriptions = await this.prisma.subscription.findMany({
      where: {
        userId: { in: [...known] },
        plan: { in: PAID_PRISMA_PLANS },
        showSupporterBadge: true,
      },
    });
    return subscriptions
      .filter((subscription) => this.isEntitled(subscription))
      .map((subscription) => subscription.userId);
  }

  private async usersSeenBy(
    viewerId: number,
    userIds: number[],
  ): Promise<Set<number>> {
    const asked = { in: userIds };
    const [athletes, coaches, clubMates, partners] = await Promise.all([
      this.prisma.coachAthlete.findMany({
        where: { userId: viewerId, athlete: { userId: asked } },
        select: { athlete: { select: { userId: true } } },
      }),
      this.prisma.coachAthlete.findMany({
        where: { athlete: { userId: viewerId }, userId: asked },
        select: { userId: true },
      }),
      this.prisma.clubMember.findMany({
        where: {
          userId: asked,
          club: { members: { some: { userId: viewerId } } },
        },
        select: { userId: true },
      }),
      this.prisma.messageThreadParticipant.findMany({
        where: {
          userId: asked,
          thread: { participants: { some: { userId: viewerId } } },
        },
        select: { userId: true },
      }),
    ]);
    return new Set([
      ...(userIds.includes(viewerId) ? [viewerId] : []),
      ...athletes.map((link) => link.athlete.userId),
      ...coaches.map((link) => link.userId),
      ...clubMates.map((member) => member.userId),
      ...partners.map((participant) => participant.userId),
    ]);
  }

  /**
   * Ensure a Stripe customer exists for this user and persist its ID.
   * Useful for flows like opening the billing portal when the user never checked out yet.
   */
  async getOrCreateStripeCustomerId(userId: number): Promise<string> {
    const subscription = await this.getOrCreateSubscription(userId);

    if (subscription.stripeCustomerId) {
      return subscription.stripeCustomerId;
    }

    const user = await this.prisma.user.findUnique({
      where: { userId },
      select: { email: true },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const customer = await this.stripeService.getOrCreateCustomer(
      userId,
      user.email,
    );

    const updated = await this.prisma.subscription.update({
      where: { subscriptionId: subscription.subscriptionId },
      data: { stripeCustomerId: customer.id },
    });

    // `customer.id` is always defined; this is just defensive.
    return updated.stripeCustomerId ?? customer.id;
  }

  /**
   * Get current subscription for a user
   */
  async getCurrentSubscription(userId: number): Promise<Subscription | null> {
    return await this.prisma.subscription.findUnique({
      where: { userId: userId },
    });
  }

  /**
   * Get or create subscription (defaults to FREE)
   */
  async getOrCreateSubscription(userId: number): Promise<Subscription> {
    try {
      await this.assertUserExistsForSubscription(userId);
    } catch (e) {
      if (e instanceof SubscriptionUserMissingError) {
        throw new NotFoundException('User not found');
      }
      throw e;
    }

    const subscription = await this.getCurrentSubscription(userId);
    if (subscription) return subscription;

    // Create free subscription by default
    try {
      return await this.prisma.subscription.create({
        data: {
          userId: userId,
          plan: SubscriptionPlan.FREE,
          status: SubscriptionStatus.active,
        },
      });
    } catch (error) {
      // A new account's first screens ask for it several times at once:
      // all find nothing, and the database keeps the first one created
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return await this.prisma.subscription.findUniqueOrThrow({
          where: { userId },
        });
      }
      throw error;
    }
  }

  /**
   * Stores a Stripe subscription for a user, after checkout or from a
   * webhook. Every Stripe subscription is a Supporter one; whether it gives
   * access depends on its status.
   */
  async saveStripeSubscription(
    userId: number,
    customerId: string,
    stripeSubscription: Stripe.Subscription,
  ): Promise<Subscription> {
    await this.assertUserExistsForSubscription(userId);

    const existing = await this.getCurrentSubscription(userId);
    const fields = this.fieldsFromStripe(stripeSubscription);
    if (existing && this.leftToTheStore(existing, fields)) {
      this.logger.warn(
        `Ignoring Stripe subscription ${stripeSubscription.id}: user ${userId} is billed by ${existing.provider}`,
      );
      return existing;
    }

    const gives =
      fields.status === SubscriptionStatus.active ||
      fields.status === SubscriptionStatus.trialing;
    // A subscription that ended, heard of late, must not undo the months a
    // one-time payment bought since
    if (existing && this.isRunningOncePayment(existing) && !gives) {
      this.logger.warn(
        `Ignoring Stripe subscription ${stripeSubscription.id} (${fields.status}): user ${userId} has a one-time payment running`,
      );
      return existing;
    }
    // Nor the subscription taken since: someone whose card failed subscribes
    // again, and the old subscription ends days later
    if (
      existing &&
      !gives &&
      this.runsOnAnotherStripeSubscription(existing, stripeSubscription.id)
    ) {
      this.logger.warn(
        `Ignoring Stripe subscription ${stripeSubscription.id} (${fields.status}): user ${userId} has ${existing.stripeSubscriptionId} running`,
      );
      return existing;
    }
    // Nor may a Supporter subscription paid beside it take a running Coach
    // plan's place: both are charged, and the smaller one would win
    if (
      existing &&
      this.givesCoachPlan(existing) &&
      !this.givesCoachPlan(fields) &&
      this.runsOnAnotherStripeSubscription(existing, stripeSubscription.id)
    ) {
      this.logger.error(
        `User ${userId} pays for Stripe subscription ${stripeSubscription.id} on top of their Coach plan ${existing.stripeSubscriptionId}: cancel and refund it`,
      );
      return existing;
    }
    const data = {
      ...fields,
      stripeCustomerId: customerId,
      stripeSubscriptionId: stripeSubscription.id,
      ...keepsEarlierRights(existing, {
        status: fields.status,
        stripeSubscriptionId: stripeSubscription.id,
      }),
      ...this.startsFreePeriod(existing, fields),
    };
    const saved = await this.prisma.subscription.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    this.warnOfStoreLeftRenewing(existing, saved);
    return this.tellOfCapacity(saved);
  }

  /**
   * Records a paid one-time Supporter payment and adds its months to the
   * user's subscription row: from now, or after the months a previous
   * payment still has to run. Idempotent: a checkout session counts once,
   * however many times Stripe tells of it (`added: false` the other times).
   */
  async addOncePayment(
    payment: {
      userId: number;
      customerId: string;
      checkoutSessionId: string;
      paymentIntentId: string | null;
      amountCents: number;
      currency: string;
      months: number;
      termsOfSaleVersion: string | null;
      termsAcceptedAt: Date | null;
    },
    now = new Date(),
  ): Promise<{ subscription: Subscription; added: boolean }> {
    const { userId } = payment;
    await this.assertUserExistsForSubscription(userId);

    return await this.prisma.$transaction(async (tx) => {
      // One at a time for a user: two payments must add up, not overlap
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ONCE_PAYMENT_LOCK}::int, ${userId}::int)`;
      const existing = await tx.subscription.findUnique({ where: { userId } });
      const already = await tx.supporterPayment.findUnique({
        where: { stripeCheckoutSessionId: payment.checkoutSessionId },
      });
      if (already && existing) return { subscription: existing, added: false };

      if (!already) {
        await tx.supporterPayment.create({
          data: {
            userId,
            stripeCheckoutSessionId: payment.checkoutSessionId,
            stripePaymentIntentId: payment.paymentIntentId,
            amountCents: payment.amountCents,
            currency: payment.currency,
            months: payment.months,
            termsOfSaleVersion: payment.termsOfSaleVersion,
            termsAcceptedAt: payment.termsAcceptedAt,
          },
        });
      }

      // The checkout refuses someone a store already bills. Paid anyway
      // (two tabs, an App Store purchase in between): the payment is kept
      // on record and their subscription left alone, for a refund by hand
      if (existing && this.hasOtherSupport(existing, now)) {
        this.logger.error(
          `One-time payment ${payment.checkoutSessionId} of user ${userId} was paid on top of running Supporter rights (${existing.provider ?? 'granted by hand'}): refund it`,
        );
        return { subscription: existing, added: false };
      }

      const running =
        existing && this.isRunningOncePayment(existing, now) ? existing : null;
      const data = {
        plan: PrismaSubscriptionPlan.SUPPORTER,
        provider: BillingProvider.stripe,
        billingInterval: PrismaBillingInterval.once,
        status: SubscriptionStatus.active,
        amountCents: payment.amountCents,
        currency: payment.currency,
        // A payment made while another still runs extends it
        currentPeriodStart: running?.currentPeriodStart ?? now,
        currentPeriodEnd: oncePeriodEnd(
          now,
          running?.currentPeriodEnd ?? null,
          payment.months,
        ),
        trialEnd: null,
        cancelAtPeriodEnd: false,
        stripeCustomerId: payment.customerId,
        // No subscription behind it; a founder's rights went with theirs.
        // The coaching rights of a one-time support bought before Coach
        // went on sale last for as long as it is extended without a gap
        stripeSubscriptionId: null,
        isFounder: false,
        legacyCoaching: running?.legacyCoaching ?? false,
      };
      const subscription = await tx.subscription.upsert({
        where: { userId },
        create: { userId, ...data },
        update: data,
      });
      return { subscription, added: true };
    });
  }

  /**
   * Takes back the months of a one-time payment refunded in full. Returns
   * null when the payment is not one of ours, or was refunded already.
   */
  async refundOncePayment(
    paymentIntentId: string,
    now = new Date(),
  ): Promise<{ subscription: Subscription; ended: boolean } | null> {
    return await this.prisma.$transaction(async (tx) => {
      const payment = await tx.supporterPayment.findUnique({
        where: { stripePaymentIntentId: paymentIntentId },
      });
      if (!payment || payment.refundedAt) return null;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ONCE_PAYMENT_LOCK}::int, ${payment.userId}::int)`;
      // Two webhooks of the same refund: the second finds it done
      const marked = await tx.supporterPayment.updateMany({
        where: {
          supporterPaymentId: payment.supporterPaymentId,
          refundedAt: null,
        },
        data: { refundedAt: now },
      });
      if (marked.count === 0) return null;

      const subscription = await tx.subscription.findUnique({
        where: { userId: payment.userId },
      });
      // The months went to a row that has moved on since (a subscription
      // taken later): nothing of them is left to take back
      if (
        !subscription ||
        subscription.billingInterval !== PrismaBillingInterval.once ||
        !subscription.currentPeriodEnd
      ) {
        return subscription ? { subscription, ended: false } : null;
      }
      const { periodEnd, ended } = oncePeriodEndAfterRefund(
        now,
        subscription.currentPeriodEnd,
        payment.months,
      );
      const updated = await tx.subscription.update({
        where: { subscriptionId: subscription.subscriptionId },
        data: {
          currentPeriodEnd: periodEnd,
          ...(ended && { status: SubscriptionStatus.canceled }),
        },
      });
      return { subscription: updated, ended };
    });
  }

  /**
   * Ends the one-time payments whose months ran out: nothing renews them
   * and no webhook says so. Their rights stopped with the period already
   * (isEntitled); this settles the status. Returns the rows it ended, each
   * once even when two containers run it together.
   */
  async expireOncePayments(now = new Date()): Promise<Subscription[]> {
    const due = await this.prisma.subscription.findMany({
      where: {
        billingInterval: PrismaBillingInterval.once,
        status: {
          in: [SubscriptionStatus.active, SubscriptionStatus.trialing],
        },
        currentPeriodEnd: { lte: now },
      },
    });
    const ended: Subscription[] = [];
    for (const subscription of due) {
      const { count } = await this.prisma.subscription.updateMany({
        where: {
          subscriptionId: subscription.subscriptionId,
          billingInterval: PrismaBillingInterval.once,
          status: subscription.status,
          currentPeriodEnd: { lte: now },
        },
        data: { status: SubscriptionStatus.canceled },
      });
      if (count === 1) {
        ended.push({ ...subscription, status: SubscriptionStatus.canceled });
      }
    }
    return ended;
  }

  /**
   * Create subscription from Stripe checkout
   */
  async createSubscriptionFromCheckout(
    userId: number,
    customerId: string,
    subscriptionId: string,
  ): Promise<Subscription> {
    const stripeSubscription =
      await this.stripeService.getSubscription(subscriptionId);
    if (!stripeSubscription) {
      throw new NotFoundException('Stripe subscription not found');
    }
    return this.saveStripeSubscription(userId, customerId, stripeSubscription);
  }

  /**
   * Update subscription from Stripe webhook
   */
  async updateSubscriptionFromWebhook(
    stripeSubscription: Stripe.Subscription,
  ): Promise<Subscription> {
    // Events name a discount by its id: read it in full when there is one
    if (stripeSubscription.discounts?.some((d) => typeof d === 'string')) {
      stripeSubscription =
        (await this.stripeService.getSubscription(stripeSubscription.id)) ??
        stripeSubscription;
    }
    const existing = await this.prisma.subscription.findUnique({
      where: { stripeSubscriptionId: stripeSubscription.id },
    });
    if (existing) {
      // An old Stripe subscription ending must not undo an App Store one
      let fields = this.fieldsFromStripe(stripeSubscription);
      if (this.billedByAnotherStore(existing, BillingProvider.stripe)) {
        fields = this.fieldsFromStripe(
          await this.currentStripeSubscription(stripeSubscription),
        );
      }
      if (this.leftToTheStore(existing, fields)) return existing;
      const saved = await this.prisma.subscription.update({
        where: { subscriptionId: existing.subscriptionId },
        data: {
          ...fields,
          ...keepsEarlierRights(existing, { status: fields.status }),
          ...this.startsFreePeriod(existing, fields),
        },
      });
      this.warnOfStoreLeftRenewing(existing, saved);
      return this.tellOfCapacity(saved);
    }

    // The webhook can arrive before checkout.session.completed: find the
    // user from the customer
    this.logger.warn(
      `Subscription not found for Stripe subscription ID: ${stripeSubscription.id}, creating from webhook`,
    );
    const customerId = stripeSubscription.customer as string;
    const customer = await this.stripeService.getCustomer(customerId);
    const userId = customer.metadata?.userId;
    if (!userId) {
      throw new NotFoundException('User ID not found in customer metadata');
    }
    return this.saveStripeSubscription(
      Number.parseInt(userId, 10),
      customerId,
      await this.currentStripeSubscription(stripeSubscription),
    );
  }

  /**
   * An event announcing a running Coach plan can come late: the subscription
   * as Stripe has it now, for such a plan takes the place of a store's.
   */
  private async currentStripeSubscription(
    stripeSubscription: Stripe.Subscription,
  ): Promise<Stripe.Subscription> {
    if (!this.givesCoachPlan(this.fieldsFromStripe(stripeSubscription))) {
      return stripeSubscription;
    }
    return (
      (await this.stripeService.getSubscription(stripeSubscription.id)) ??
      stripeSubscription
    );
  }

  /**
   * Where a Stripe subscription stands, whoever it belongs to: a user, or
   * a club for its Club plan.
   */
  timelineOfStripe(stripeSubscription: Stripe.Subscription) {
    const { status, currentPeriodEnd, cancelAtPeriodEnd } =
      this.fieldsFromStripe(stripeSubscription);
    return { status, currentPeriodEnd, cancelAtPeriodEnd };
  }

  private fieldsFromStripe(stripeSubscription: Stripe.Subscription) {
    // Billing periods moved to subscription items in recent API versions
    const stripeSub = stripeSubscription as Stripe.Subscription & {
      current_period_start?: number;
      current_period_end?: number;
    };
    const item = stripeSubscription.items?.data?.[0] as
      | (Stripe.SubscriptionItem & {
          current_period_start?: number;
          current_period_end?: number;
        })
      | undefined;
    const date = (seconds: number | null | undefined) =>
      seconds != null ? new Date(seconds * 1000) : null;
    const price = item?.price;
    return {
      plan: planOfStripePrice(price?.lookup_key),
      provider: BillingProvider.stripe,
      billingInterval: this.billingIntervalOf(price),
      // Founders keep the price they subscribed at, whatever it was
      amountCents: price?.unit_amount ?? null,
      currency: price?.currency ?? null,
      status: this.mapStatusToPrisma(stripeSubscription.status),
      currentPeriodStart: date(
        stripeSub.current_period_start ?? item?.current_period_start,
      ),
      currentPeriodEnd: date(
        stripeSub.current_period_end ?? item?.current_period_end,
      ),
      trialEnd: date(stripeSubscription.trial_end),
      cancelAtPeriodEnd: stripeSubscription.cancel_at_period_end ?? false,
      ...discountOf(stripeSubscription, price?.unit_amount ?? null),
    };
  }

  private billingIntervalOf(
    price: Stripe.Price | undefined,
  ): PrismaBillingInterval | null {
    switch (price?.recurring?.interval) {
      case 'month':
        return PrismaBillingInterval.month;
      case 'year':
        return PrismaBillingInterval.year;
      default:
        return null;
    }
  }

  /**
   * Cancel subscription (at period end)
   */
  async cancelSubscription(userId: number): Promise<Subscription> {
    const subscription = await this.getCurrentSubscription(userId);
    if (!subscription) {
      throw new NotFoundException('Subscription not found');
    }
    this.assertNotBilledByAppStore(subscription);

    if (!subscription.stripeSubscriptionId) {
      throw new NotFoundException('Stripe subscription ID not found');
    }

    await this.stripeService.cancelSubscriptionAtPeriodEnd(
      subscription.stripeSubscriptionId,
    );

    return await this.prisma.subscription.update({
      where: { subscriptionId: subscription.subscriptionId },
      data: {
        cancelAtPeriodEnd: true,
      },
    });
  }

  /**
   * Resume subscription
   */
  async resumeSubscription(userId: number): Promise<Subscription> {
    const subscription = await this.getCurrentSubscription(userId);
    if (!subscription) {
      throw new NotFoundException('Subscription not found');
    }
    this.assertNotBilledByAppStore(subscription);

    if (!subscription.stripeSubscriptionId) {
      throw new NotFoundException('Stripe subscription ID not found');
    }

    await this.stripeService.resumeSubscription(
      subscription.stripeSubscriptionId,
    );

    return await this.prisma.subscription.update({
      where: { subscriptionId: subscription.subscriptionId },
      data: {
        cancelAtPeriodEnd: false,
      },
    });
  }

  /**
   * Get max athletes for a user's plan
   */
  async getMaxAthletesForUser(userId: number): Promise<number | null> {
    // Nothing is sold without billing, so nothing is limited
    if (!this.stripeService.billingEnabled) return null;

    const subscription = await this.getOrCreateSubscription(userId);
    return this.entitlements(subscription).maxCoachedAthletes;
  }

  /** The offer a subscription gives right now. */
  offerOf(subscription: Subscription, now = new Date()): Offer {
    if (!this.isEntitled(subscription, now)) return Offer.FREE;
    return OFFER_OF_PLAN[subscription.plan];
  }

  /** Whether the user's Coach trial is running */
  coachTrialRunning(
    subscription: Pick<Subscription, 'coachTrialEndsAt'>,
    now = new Date(),
  ): boolean {
    return (
      subscription.coachTrialEndsAt !== null &&
      subscription.coachTrialEndsAt > now
    );
  }

  /**
   * Whether the user's coach tools preview is running. No preview starts
   * any more (the tools are the Coach plans'); those given in December 2026
   * run to their end
   */
  coachToolsPreviewRunning(
    subscription: Pick<Subscription, 'coachToolsPreviewEndsAt'>,
    now = new Date(),
  ): boolean {
    return (
      subscription.coachToolsPreviewEndsAt !== null &&
      subscription.coachToolsPreviewEndsAt > now
    );
  }

  /** What a subscription gives right now, founders' rights included. */
  entitlements(
    subscription: Subscription,
    now = new Date(),
  ): OfferEntitlements {
    return effectiveEntitlements({
      offer: this.offerOf(subscription, now),
      isFounder: subscription.isFounder,
      legacyCoaching: subscription.legacyCoaching,
      coachTrial: this.coachTrialRunning(subscription, now),
      coachToolsPreview: this.coachToolsPreviewRunning(subscription, now),
    });
  }

  /** The offer and founder status of a user, for their AI allowance. */
  async offerForUser(
    userId: number,
  ): Promise<{ offer: Offer; isFounder: boolean }> {
    const subscription = await this.getOrCreateSubscription(userId);
    const offer = this.offerOf(subscription);
    return {
      offer,
      isFounder: offer !== Offer.FREE && subscription.isFounder,
    };
  }

  /**
   * Athletes the user follows individually, on their own or through a club:
   * those a plan's limit counts. A club's collective sessions need no link,
   * a pair never has more than one, and a club's Organisation pays for the
   * athletes its coaches follow there.
   */
  async coachedAthletes(
    userId: number,
    client: Pick<PrismaService, 'coachAthlete' | 'clubSubscription'> = this
      .prisma,
  ): Promise<number> {
    return client.coachAthlete.count({
      where: {
        ...(await countedLinksOf(client, userId)),
        ...REAL_ATHLETE_LINK,
      },
    });
  }

  /**
   * Lets a coach take one more athlete, or throws ATHLETE_LIMIT_REACHED:
   * past the free limit, a coach takes a Coach plan first. The lock makes
   * two athletes joining together count each other.
   */
  async admitAthlete(
    userId: number,
    now = new Date(),
    /** The athlete to link: one already linked is counted already */
    athleteId?: number,
  ): Promise<void> {
    // Nothing is sold without billing, so nothing is limited
    if (!this.stripeService.billingEnabled) return;
    if (
      athleteId !== undefined &&
      (await this.prisma.coachAthlete.findFirst({
        where: { userId, athleteId },
        select: { coachAthleteId: true },
      }))
    ) {
      return;
    }
    await this.getOrCreateSubscription(userId);
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${COACH_TRIAL_LOCK}::int, ${userId}::int)`;
      const subscription = await tx.subscription.findUniqueOrThrow({
        where: { userId },
      });
      const limit = this.entitlements(subscription, now).maxCoachedAthletes;
      if (limit === null) return;
      if ((await this.coachedAthletes(userId, tx)) >= limit) {
        throw athleteLimitReached(limit);
      }
    }, ADMISSION_TRANSACTION);
  }

  /** Previews that ended between two instants: what the hourly job reports */
  coachToolsPreviewsEndedBetween(
    from: Date,
    to: Date,
  ): Promise<Subscription[]> {
    return this.prisma.subscription.findMany({
      where: { coachToolsPreviewEndsAt: { gt: from, lte: to } },
    });
  }

  /** The coach was told of the trial that started on its own */
  async markCoachTrialSeen(userId: number, now = new Date()): Promise<void> {
    await this.prisma.subscription.updateMany({
      where: {
        userId,
        coachTrialUsedAt: { not: null },
        coachTrialSeenAt: null,
      },
      data: { coachTrialSeenAt: now },
    });
  }

  /** Coaching as the app shows it; null where nothing is sold */
  async coachingOf(
    subscription: Subscription,
    now = new Date(),
  ): Promise<CurrentSubscriptionDto['coaching']> {
    if (!this.stripeService.billingEnabled) return null;
    const running = this.coachTrialRunning(subscription, now);
    return {
      athletes: await this.coachedAthletes(subscription.userId),
      legacy:
        this.isEntitled(subscription, now) &&
        subscription.plan !== PrismaSubscriptionPlan.FREE &&
        (subscription.legacyCoaching || subscription.isFounder),
      plansAvailable: this.stripeService.sellsCoachPlans,
      trial: {
        status: running
          ? 'running'
          : subscription.coachTrialUsedAt
            ? 'over'
            : 'available',
        endsAt: subscription.coachTrialEndsAt,
        unseen:
          subscription.coachTrialUsedAt !== null &&
          subscription.coachTrialSeenAt === null,
      },
      previewEndsAt: subscription.coachToolsPreviewEndsAt,
      waitingAthletes: await this.prisma.coachInvitation.count({
        where: {
          coachUserId: subscription.userId,
          status: 'PENDING',
          awaitingCapacity: true,
        },
      }),
    };
  }

  /**
   * Trials that ended between two instants, for accounts that took no
   * Coach plan since: what the hourly job reports, once each.
   */
  coachTrialsEndedBetween(from: Date, to: Date): Promise<Subscription[]> {
    return this.prisma.subscription.findMany({
      where: { coachTrialEndsAt: { gt: from, lte: to } },
    });
  }

  async canAddAthlete(userId: number): Promise<boolean> {
    const maxAthletes = await this.getMaxAthletesForUser(userId);
    if (maxAthletes === null) {
      return true; // Unlimited
    }

    const currentCount = await this.coachedAthletes(userId);

    return currentCount < maxAthletes;
  }

  /**
   * Whether the subscription gives its benefits now. A store's (App Store,
   * Google Play) also stops at the end of its period, should the store's
   * notification be missed;
   * so does a one-time payment, which nothing renews and no webhook ends.
   */
  isEntitled(subscription: Subscription, now = new Date()): boolean {
    const active =
      subscription.status === SubscriptionStatus.active ||
      subscription.status === SubscriptionStatus.trialing;
    const endsWithItsPeriod =
      subscription.provider === BillingProvider.apple ||
      subscription.provider === BillingProvider.google ||
      subscription.billingInterval === PrismaBillingInterval.once ||
      // Granted by hand until a day (grant-offer): nothing renews it
      (subscription.provider === null &&
        subscription.stripeSubscriptionId === null &&
        subscription.plan !== PrismaSubscriptionPlan.FREE &&
        subscription.currentPeriodEnd !== null);
    if (!endsWithItsPeriod) return active;
    return (
      active &&
      subscription.currentPeriodEnd !== null &&
      subscription.currentPeriodEnd > now
    );
  }

  /** A one-time payment whose months are still running */
  /** Whether the row holds a running subscription other than this Stripe one */
  private runsOnAnotherStripeSubscription(
    existing: Subscription,
    stripeSubscriptionId: string,
  ): boolean {
    return (
      existing.stripeSubscriptionId !== null &&
      existing.stripeSubscriptionId !== stripeSubscriptionId &&
      (existing.status === SubscriptionStatus.active ||
        existing.status === SubscriptionStatus.trialing)
    );
  }

  isRunningOncePayment(
    subscription: Subscription | null,
    now = new Date(),
  ): boolean {
    return (
      subscription !== null &&
      subscription.billingInterval === PrismaBillingInterval.once &&
      this.isEntitled(subscription, now)
    );
  }

  /**
   * Running Supporter rights that no one-time payment gave: a subscription,
   * a store's, or rights granted by hand. A one-time payment must never
   * replace them: it would end rights that have no end.
   */
  hasOtherSupport(
    subscription: Subscription | null,
    now = new Date(),
  ): boolean {
    return (
      subscription !== null &&
      subscription.plan !== PrismaSubscriptionPlan.FREE &&
      subscription.billingInterval !== PrismaBillingInterval.once &&
      this.isEntitled(subscription, now)
    );
  }

  /** A subscription still running with the other store is left alone */
  private billedByAnotherStore(
    subscription: Subscription,
    provider: BillingProvider,
  ): boolean {
    return (
      subscription.provider !== null &&
      subscription.provider !== provider &&
      this.isEntitled(subscription)
    );
  }

  /**
   * Whether a store's running subscription stays over what Stripe says. A
   * Coach plan that runs always takes over: it is paid for, gives more, and
   * no store sells it.
   */
  private leftToTheStore(
    existing: Subscription,
    fields: { plan: PrismaSubscriptionPlan; status: SubscriptionStatus },
  ): boolean {
    return (
      this.billedByAnotherStore(existing, BillingProvider.stripe) &&
      !this.givesCoachPlan(fields)
    );
  }

  /**
   * Whether the row is a Coach plan Stripe bills, a payment being retried
   * included: a store's notification about the Supporter subscription it
   * followed must not take its place.
   */
  private holdsCoachPlan(subscription: Subscription): boolean {
    return (
      subscription.provider === BillingProvider.stripe &&
      (this.givesCoachPlan(subscription) ||
        (COACH_PRISMA_PLANS.includes(subscription.plan) &&
          subscription.status === SubscriptionStatus.past_due))
    );
  }

  /** The Coach plan was paid while the store was still set to renew */
  private warnOfStoreLeftRenewing(
    before: Subscription | null,
    saved: Subscription,
  ): void {
    if (
      !before?.provider ||
      !before.currentPeriodEnd ||
      before.cancelAtPeriodEnd ||
      !this.billedByAnotherStore(before, BillingProvider.stripe)
    ) {
      return;
    }
    this.warnOfDoubleBilling(saved, before.provider, before.currentPeriodEnd);
  }

  /**
   * Someone on a Coach plan whose store would charge Supporter again: only
   * they can stop it, on their phone, so they are told. Also when the Coach
   * plan is ending: it may be resumed, and nobody would know by then.
   */
  private warnOfDoubleBilling(
    subscription: Subscription,
    store: BillingProvider,
    renewsAt: Date,
  ): void {
    if (!this.holdsCoachPlan(subscription)) return;
    this.eventEmitter?.emit(
      StoreStillRenewsEvent.SLUG,
      new StoreStillRenewsEvent({
        userId: subscription.userId,
        store: store === BillingProvider.google ? 'google' : 'apple',
        renewsAt,
      }),
    );
  }

  /** A store's subscription is changed and cancelled in that store */
  private assertNotBilledByAppStore(subscription: Subscription): void {
    if (subscription.provider === BillingProvider.apple) {
      throw new ConflictException('MANAGED_BY_APP_STORE');
    }
    if (subscription.provider === BillingProvider.google) {
      throw new ConflictException('MANAGED_BY_PLAY_STORE');
    }
  }

  /**
   * Stripe checkout and its portal are refused while a store (App Store,
   * Google Play) bills the user; once that subscription ends, the user may
   * subscribe on the web. A Coach plan, which no store sells, may be bought
   * (`offer`) as soon as the store will not renew, except by someone whose
   * earlier subscription gives unlimited athletes: they would lose them.
   */
  async assertBilledByStripe(userId: number, offer?: WebOffer): Promise<void> {
    const subscription = await this.getCurrentSubscription(userId);
    if (!subscription || !this.isEntitled(subscription)) return;
    if (
      offer &&
      COACH_PRISMA_PLANS.includes(PLAN_OF_OFFER[offer]) &&
      subscription.cancelAtPeriodEnd &&
      !subscription.legacyCoaching &&
      !subscription.isFounder
    ) {
      return;
    }
    if (subscription.provider === BillingProvider.apple) {
      throw new ConflictException('MANAGED_BY_APP_STORE');
    }
    if (subscription.provider === BillingProvider.google) {
      throw new ConflictException('MANAGED_BY_PLAY_STORE');
    }
  }

  /**
   * The UUID the iOS app passes to StoreKit as appAccountToken, created on
   * first use. Apple reports it with every transaction of the user.
   */
  /**
   * The token that ties store purchases to this user: StoreKit's
   * appAccountToken, and Google Play's obfuscated account id.
   */
  async getOrCreateAppleAccountToken(userId: number): Promise<string> {
    const subscription = await this.getOrCreateSubscription(userId);
    if (subscription.appleAppAccountToken) {
      return subscription.appleAppAccountToken;
    }
    const updated = await this.prisma.subscription.update({
      where: { subscriptionId: subscription.subscriptionId },
      data: { appleAppAccountToken: randomUUID() },
    });
    return updated.appleAppAccountToken!;
  }

  /**
   * Records an App Store purchase or restore sent by the iOS app, after its
   * signature was verified. The transaction must carry this user's account
   * token, or be one no other user has claimed.
   */
  async linkAppleTransaction(
    userId: number,
    transaction: JWSTransactionDecodedPayload,
  ): Promise<Subscription> {
    const subscription = await this.getOrCreateSubscription(userId);

    if (
      transaction.appAccountToken &&
      transaction.appAccountToken !== subscription.appleAppAccountToken
    ) {
      throw new ForbiddenException('APPLE_PURCHASE_OF_ANOTHER_ACCOUNT');
    }
    const owner = await this.prisma.subscription.findUnique({
      where: { appleOriginalTransactionId: transaction.originalTransactionId },
    });
    if (owner && owner.userId !== userId) {
      throw new ForbiddenException('APPLE_PURCHASE_OF_ANOTHER_ACCOUNT');
    }
    if (this.billedByAnotherStore(subscription, BillingProvider.apple)) {
      throw new ConflictException('ALREADY_SUPPORTER');
    }

    // Signed before Apple took it back: what the row holds since stays
    if (
      transaction.revocationDate === undefined &&
      subscription.appleRefundedPurchaseAt &&
      new Date(transaction.purchaseDate ?? 0) <=
        subscription.appleRefundedPurchaseAt
    ) {
      return subscription;
    }
    await this.noteAppleRefund(subscription, transaction);
    return this.applyAppleTransaction(subscription, transaction, null);
  }

  /**
   * Remembers which purchase Apple took back, whoever bills the row now, and
   * forgets it when Apple reverses the refund.
   */
  private async noteAppleRefund(
    { subscriptionId, appleRefundedPurchaseAt: known }: Subscription,
    transaction: JWSTransactionDecodedPayload,
  ): Promise<void> {
    const purchasedAt = new Date(transaction.purchaseDate ?? 0);
    const refunded = transaction.revocationDate !== undefined;
    if (
      refunded
        ? known && known >= purchasedAt
        : known?.getTime() !== purchasedAt.getTime()
    ) {
      return;
    }
    await this.prisma.subscription.update({
      where: { subscriptionId },
      data: { appleRefundedPurchaseAt: refunded ? purchasedAt : null },
    });
  }

  /**
   * Applies an App Store Server Notification to the subscription it belongs
   * to. A purchase the app has not linked yet is skipped: the app links it.
   */
  async applyAppleNotification(
    transaction: JWSTransactionDecodedPayload,
    renewalInfo: JWSRenewalInfoDecodedPayload | null,
  ): Promise<Subscription | null> {
    const subscription =
      (await this.prisma.subscription.findUnique({
        where: {
          appleOriginalTransactionId: transaction.originalTransactionId,
        },
      })) ??
      (transaction.appAccountToken
        ? await this.prisma.subscription.findUnique({
            where: { appleAppAccountToken: transaction.appAccountToken },
          })
        : null);
    if (!subscription) return null;
    await this.noteAppleRefund(subscription, transaction);
    if (
      this.billedByAnotherStore(subscription, BillingProvider.apple) ||
      this.holdsCoachPlan(subscription)
    ) {
      const renewsAt = new Date(transaction.expiresDate ?? 0);
      if (
        renewalInfo?.autoRenewStatus === AutoRenewStatus.ON &&
        transaction.revocationDate === undefined &&
        renewsAt > new Date()
      ) {
        this.warnOfDoubleBilling(subscription, BillingProvider.apple, renewsAt);
      }
      return subscription;
    }
    return this.applyAppleTransaction(subscription, transaction, renewalInfo);
  }

  /**
   * Records a Google Play purchase or restore sent by the Android app, once
   * read back from Google. The purchase must carry this user's account
   * token, or be one no other user has claimed.
   */
  async linkGooglePurchase(
    userId: number,
    purchaseToken: string,
    purchase: GoogleSubscriptionPurchase,
    now = new Date(),
  ): Promise<Subscription> {
    const subscription = await this.getOrCreateSubscription(userId);

    const accountId =
      purchase.externalAccountIdentifiers?.obfuscatedExternalAccountId;
    if (accountId && accountId !== subscription.appleAppAccountToken) {
      throw new ForbiddenException('GOOGLE_PURCHASE_OF_ANOTHER_ACCOUNT');
    }
    // The token, or the one it replaces after a change of plan
    const owner = await this.prisma.subscription.findFirst({
      where: {
        googlePurchaseToken: {
          in: [purchaseToken, purchase.linkedPurchaseToken].filter(
            (token): token is string => Boolean(token),
          ),
        },
      },
    });
    if (owner && owner.userId !== userId) {
      throw new ForbiddenException('GOOGLE_PURCHASE_OF_ANOTHER_ACCOUNT');
    }
    if (this.billedByAnotherStore(subscription, BillingProvider.google)) {
      throw new ConflictException('ALREADY_SUPPORTER');
    }

    return this.applyGooglePurchase(subscription, purchaseToken, purchase, now);
  }

  /** The subscription a Google Play purchase token belongs to, if linked */
  findByGooglePurchaseToken(purchaseToken: string) {
    return this.prisma.subscription.findUnique({
      where: { googlePurchaseToken: purchaseToken },
    });
  }

  /**
   * Applies the state of a purchase, as just read from Google after one of
   * its notifications, to the subscription it belongs to. A purchase the
   * app has not linked yet is skipped: the app links it.
   */
  async applyGoogleNotification(
    purchaseToken: string,
    purchase: GoogleSubscriptionPurchase,
    now = new Date(),
  ): Promise<{ before: Subscription; after: Subscription } | null> {
    // By its token; by the token it replaces, after a change of plan made in
    // Google Play; or by the account the purchase was made for
    const accountId =
      purchase.externalAccountIdentifiers?.obfuscatedExternalAccountId;
    const before =
      (await this.findByGooglePurchaseToken(purchaseToken)) ??
      (purchase.linkedPurchaseToken
        ? await this.findByGooglePurchaseToken(purchase.linkedPurchaseToken)
        : null) ??
      (accountId && UUID.test(accountId)
        ? await this.prisma.subscription.findUnique({
            where: { appleAppAccountToken: accountId },
          })
        : null);
    if (!before) return null;
    if (
      this.billedByAnotherStore(before, BillingProvider.google) ||
      this.holdsCoachPlan(before)
    ) {
      const [line] = purchase.lineItems ?? [];
      const renewsAt = new Date(line?.expiryTime ?? 0);
      if (line?.autoRenewingPlan?.autoRenewEnabled && renewsAt > now) {
        this.warnOfDoubleBilling(before, BillingProvider.google, renewsAt);
      }
      return { before, after: before };
    }
    return {
      before,
      after: await this.applyGooglePurchase(
        before,
        purchaseToken,
        purchase,
        now,
      ),
    };
  }

  private async applyGooglePurchase(
    subscription: Subscription,
    purchaseToken: string,
    purchase: GoogleSubscriptionPurchase,
    now: Date,
  ): Promise<Subscription> {
    const fields = googleSubscriptionFields(purchaseToken, purchase, now);
    return await this.saveFromStore(subscription, {
      ...fields,
      // The row is Google Play's now: nothing of another store remains
      stripeSubscriptionId: null,
      ...(subscription.googlePurchaseToken === purchaseToken
        ? keepsEarlierRights(subscription, { status: fields.status })
        : keepsEarlierRights(subscription, {
            status: fields.status,
            googlePurchaseToken: purchaseToken,
          })),
    });
  }

  /**
   * Writes what a store says, unless the row changed hands since it was
   * read: a Coach plan paid in between stays.
   */
  private async saveFromStore(
    read: Subscription,
    data: Prisma.SubscriptionUncheckedUpdateManyInput,
  ): Promise<Subscription> {
    const { subscriptionId, provider, stripeSubscriptionId } = read;
    const { count } = await this.prisma.subscription.updateMany({
      where: { subscriptionId, provider, stripeSubscriptionId },
      data,
    });
    if (count === 0) {
      this.logger.warn(
        `Store update skipped: the subscription of user ${read.userId} changed meanwhile`,
      );
    }
    return await this.prisma.subscription.findUniqueOrThrow({
      where: { subscriptionId },
    });
  }

  private async applyAppleTransaction(
    subscription: Subscription,
    transaction: JWSTransactionDecodedPayload,
    renewalInfo: JWSRenewalInfoDecodedPayload | null,
  ): Promise<Subscription> {
    const fields = appleSubscriptionFields(
      transaction,
      renewalInfo,
      new Date(),
    );

    // Notifications can arrive out of order: an earlier period's transaction
    // only updates the renewal status, unless it was refunded. A purchase made
    // since a refund is never earlier than the period Apple took back.
    const refundedAt = subscription.appleRefundedPurchaseAt;
    const boughtSinceRefund =
      refundedAt !== null &&
      subscription.currentPeriodStart !== null &&
      subscription.currentPeriodStart <= refundedAt &&
      new Date(transaction.purchaseDate ?? 0) > refundedAt;
    const earlierPeriod =
      !boughtSinceRefund &&
      subscription.provider === BillingProvider.apple &&
      subscription.appleOriginalTransactionId ===
        transaction.originalTransactionId &&
      transaction.revocationDate === undefined &&
      subscription.currentPeriodEnd !== null &&
      fields.currentPeriodEnd !== null &&
      fields.currentPeriodEnd < subscription.currentPeriodEnd;
    const data = earlierPeriod
      ? { cancelAtPeriodEnd: fields.cancelAtPeriodEnd }
      : {
          // Without renewal info, a cancellation of what the row held before
          // says nothing of this subscription: taken as renewing, which it
          // is when just bought, until Apple tells
          ...(subscription.provider !== BillingProvider.apple && {
            cancelAtPeriodEnd: false,
          }),
          ...fields,
          ...keepsEarlierRights(subscription, {
            status: fields.status,
            appleOriginalTransactionId: fields.appleOriginalTransactionId,
          }),
        };

    return await this.saveFromStore(subscription, data);
  }

  /**
   * Check if user has access to AI features
   */
  async hasAIFeaturesAccess(userId: number): Promise<boolean> {
    const subscription = await this.getOrCreateSubscription(userId);
    return this.entitlements(subscription).hostedAi;
  }

  /**
   * Check if user is over athlete limit (for downgrade handling)
   */
  async isOverAthleteLimit(userId: number): Promise<boolean> {
    const maxAthletes = await this.getMaxAthletesForUser(userId);
    if (maxAthletes === null) {
      return false; // Unlimited
    }

    const currentCount = await this.coachedAthletes(userId);

    return currentCount > maxAthletes;
  }

  /**
   * Map Stripe subscription status to Prisma enum
   */
  private mapStatusToPrisma(
    status: Stripe.Subscription.Status,
  ): SubscriptionStatus {
    switch (status) {
      case 'active':
        return SubscriptionStatus.active;
      case 'canceled':
        return SubscriptionStatus.canceled;
      case 'past_due':
        return SubscriptionStatus.past_due;
      case 'trialing':
        return SubscriptionStatus.trialing;
      case 'incomplete':
        return SubscriptionStatus.incomplete;
      case 'incomplete_expired':
        return SubscriptionStatus.incomplete_expired;
      case 'unpaid':
        return SubscriptionStatus.unpaid;
      default:
        return SubscriptionStatus.active;
    }
  }

  private async assertUserExistsForSubscription(userId: number): Promise<void> {
    if (!Number.isInteger(userId) || userId <= 0) {
      throw new BadRequestException('Invalid user id');
    }

    const user = await this.prisma.user.findUnique({
      where: { userId },
      select: { userId: true },
    });

    if (!user) {
      throw new SubscriptionUserMissingError(userId);
    }
  }
}
