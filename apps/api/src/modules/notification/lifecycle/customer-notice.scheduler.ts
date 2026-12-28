import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import { Cron } from '@nestjs/schedule';

import {
  BillingInterval,
  BillingProvider,
  ClubPlanOffer,
  ClubRole,
  LifecycleEmailKind,
  Prisma,
  SubscriptionPlan,
  SubscriptionStatus,
} from '@openathlete/database';
import {
  ApiEnvSchemaType,
  CLUB_PLAN_PRICE_CENTS,
  EmailLanguage,
  ORGANISATION_CURRENCIES,
  ORGANISATION_TIERS,
  TERMS_OF_SALE_VERSION,
} from '@openathlete/shared';

import { maskEmail } from 'src/common/utils/mask-email';
import {
  CheckoutRecoverableEvent,
  PaymentFailedEvent,
  StoreStillRenewsEvent,
} from 'src/events';
import {
  AnalyticsService,
  stableUuid,
} from 'src/modules/analytics/analytics.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { termsOfSaleUrl } from 'src/modules/subscription/services/checkout-terms';
import { StripeService } from 'src/modules/subscription/services/stripe.service';
import { SubscriptionService } from 'src/modules/subscription/services/subscription.service';

import { formatEuros, formatPrice } from '../emails/core/format';
import { EmailFooter } from '../emails/core/layout';
import { buildCheckoutRecoveryEmail } from '../emails/templates/lifecycle/checkout-recovery.template';
import { LifecycleEmail } from '../emails/templates/lifecycle/common';
import { buildPaymentFailedEmail } from '../emails/templates/lifecycle/payment-failed.template';
import { buildRenewalNoticeEmail } from '../emails/templates/lifecycle/renewal-notice.template';
import { buildStoreStillRenewsEmail } from '../emails/templates/lifecycle/store-still-renews.template';
import { buildTermsUpdatedEmail } from '../emails/templates/lifecycle/terms-updated.template';
import { EmailTransportService } from '../services/email-transport.service';
import { campaignLink } from './campaign-link';
import { LIST_OF_KIND } from './email-lists';
import { listFooter, unsubscribeHeaders } from './list-email';
import {
  RENEWAL_NOTICE_DAYS,
  renewalNoticeDue,
  renewalRef,
} from './renewal-notice';

const DAY = 24 * 60 * 60 * 1000;

/** The day the terms of sale in force went online */
const TERMS_OF_SALE_SINCE = new Date(`${TERMS_OF_SALE_VERSION}T00:00:00Z`);

const PLAN_NAMES: Record<SubscriptionPlan, string> = {
  [SubscriptionPlan.FREE]: 'OpenAthlete',
  [SubscriptionPlan.SUPPORTER]: 'Supporter',
  [SubscriptionPlan.COACH]: 'Coach',
  [SubscriptionPlan.COACH_PRO]: 'Coach Pro',
};

const PAID_PLANS = [
  SubscriptionPlan.SUPPORTER,
  SubscriptionPlan.COACH,
  SubscriptionPlan.COACH_PRO,
];

interface Recipient {
  userId: number;
  email: string;
  firstName: string;
  language: string;
}

/**
 * The notices a paying customer is owed, whoever they are: the notice of a
 * yearly renewal, and the notice of new terms of sale for the customers
 * the lifecycle sequence does not write to. That sequence only knows
 * onboarded athletes; a coach who pays for a plan may have no athlete
 * profile, and is owed these two all the same.
 */
@Injectable()
export class CustomerNoticeScheduler {
  private readonly logger = new Logger(CustomerNoticeScheduler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly transport: EmailTransportService,
    private readonly config: ConfigService<ApiEnvSchemaType, true>,
    private readonly subscriptions: SubscriptionService,
    private readonly stripe: StripeService,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {}

  @Cron('27 * * * *')
  async run(now = new Date()): Promise<number> {
    if (!this.stripe.billingEnabled || !this.transport.isEnabled()) return 0;
    try {
      const sent =
        (await this.sendRenewalNotices(now)) +
        (await this.sendClubRenewalNotices(now)) +
        (await this.sendTermsNotices(now));
      if (sent > 0) this.logger.log(`Sent ${sent} customer notices`);
      return sent;
    } catch (error) {
      this.logger.error(
        `Customer notices: ${error instanceof Error ? error.message : String(error)}`,
      );
      return 0;
    }
  }

  /**
   * Yearly subscriptions Stripe renews within 45 days. The App Store and
   * Google Play send their own reminders; a one-time payment renews
   * nothing.
   */
  async sendRenewalNotices(now: Date): Promise<number> {
    const renewing = await this.prisma.subscription.findMany({
      where: {
        plan: { in: PAID_PLANS },
        provider: BillingProvider.stripe,
        billingInterval: BillingInterval.year,
        status: {
          in: [SubscriptionStatus.active, SubscriptionStatus.trialing],
        },
        cancelAtPeriodEnd: false,
        currentPeriodEnd: {
          gt: now,
          lte: new Date(now.getTime() + RENEWAL_NOTICE_DAYS * DAY),
        },
      },
      include: {
        user: {
          select: {
            userId: true,
            email: true,
            firstName: true,
            language: true,
            lifecycleEmails: {
              where: { kind: LifecycleEmailKind.SUPPORTER_RENEWAL_NOTICE },
              select: { ref: true },
            },
          },
        },
      },
    });

    let sent = 0;
    for (const { user, ...subscription } of renewing) {
      const renewsAt = subscription.currentPeriodEnd;
      if (!renewsAt || subscription.amountCents === null) continue;
      const due = renewalNoticeDue({
        now,
        renewsAt,
        cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
        sentFor: user.lifecycleEmails.map((email) => email.ref),
      });
      if (!due) continue;
      const amountCents = subscription.amountCents;
      const ok = await this.send(
        user,
        LifecycleEmailKind.SUPPORTER_RENEWAL_NOTICE,
        renewalRef(renewsAt),
        now,
        (base, link) =>
          buildRenewalNoticeEmail({
            ...base,
            plan: PLAN_NAMES[subscription.plan],
            renewsOn: renewsAt,
            price: formatEuros(base.language, amountCents),
            // Opens the cancellation on the subscription page
            cancelUrl: link(
              `${this.appUrl()}/dashboard/settings?tab=subscription&cancel=1`,
            ),
          }),
      );
      if (ok) sent++;
    }
    return sent;
  }

  /**
   * The same notice for the plan of a club paid online, to the club's
   * owner, who alone can stop it: an association is owed it like a
   * consumer is. The Club plan renews each year; an Organisation renews
   * its 12-month commitment, paid monthly or at once, and has no renewal
   * to announce when billed monthly without commitment (or moving to it).
   */
  async sendClubRenewalNotices(now: Date): Promise<number> {
    const window = {
      gt: now,
      lte: new Date(now.getTime() + RENEWAL_NOTICE_DAYS * DAY),
    };
    const renewing = await this.prisma.clubSubscription.findMany({
      where: {
        // Paid online: a plan granted by hand renews nothing
        stripeSubscriptionId: { not: null },
        status: {
          in: [SubscriptionStatus.active, SubscriptionStatus.trialing],
        },
        cancelAtPeriodEnd: false,
        OR: [
          { offer: ClubPlanOffer.CLUB, currentPeriodEnd: window },
          {
            offer: ClubPlanOffer.ORGANISATION,
            flexibleFrom: null,
            commitmentEndsAt: window,
          },
        ],
      },
      select: {
        clubId: true,
        currentPeriodEnd: true,
        offer: true,
        athleteLimit: true,
        billing: true,
        currency: true,
        commitmentEndsAt: true,
        club: {
          select: {
            name: true,
            members: {
              where: { role: ClubRole.OWNER },
              select: {
                user: {
                  select: {
                    userId: true,
                    email: true,
                    firstName: true,
                    language: true,
                    lifecycleEmails: {
                      where: {
                        kind: LifecycleEmailKind.SUPPORTER_RENEWAL_NOTICE,
                      },
                      select: { ref: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    let sent = 0;
    for (const { clubId, club, ...plan } of renewing) {
      const owner = club.members[0]?.user;
      const organisation = plan.offer === ClubPlanOffer.ORGANISATION;
      const renewsAt = organisation
        ? plan.commitmentEndsAt
        : plan.currentPeriodEnd;
      const currency = ORGANISATION_CURRENCIES.find(
        (code) => code === plan.currency,
      );
      const tier = ORGANISATION_TIERS.find(
        (option) => option.maxAthletes === plan.athleteLimit,
      );
      // shortcut: the price list, not the Stripe price; read the price's
      // currency_options once an Organisation price changes for clubs on it
      const cents =
        tier && currency && plan.billing
          ? tier.prices[currency][plan.billing]
          : null;
      if (!renewsAt || !owner) continue;
      if (organisation && (!tier || !currency || cents === null)) {
        this.logger.warn(`No price to announce for the plan of club ${clubId}`);
        continue;
      }
      // One notice per club and renewal; a new owner gets their own
      const ref = `club-${clubId}:${renewalRef(renewsAt)}`;
      if (owner.lifecycleEmails.some((email) => email.ref === ref)) continue;
      const ok = await this.send(
        owner,
        LifecycleEmailKind.SUPPORTER_RENEWAL_NOTICE,
        ref,
        now,
        (base, link) =>
          buildRenewalNoticeEmail({
            ...base,
            ...(organisation && tier && currency && cents !== null
              ? {
                  plan: 'Organisation',
                  price: formatPrice(base.language, cents, currency),
                  organisation: {
                    clubName: club.name,
                    athletes: tier.maxAthletes,
                    monthly: plan.billing === 'monthly',
                  },
                }
              : {
                  plan: `Club (${club.name})`,
                  price: formatEuros(base.language, CLUB_PLAN_PRICE_CENTS),
                }),
            renewsOn: renewsAt,
            club: true,
            cancelUrl: link(
              `${this.appUrl()}/dashboard/settings?tab=clubs&club=${clubId}&cancel=1`,
            ),
          }),
      );
      if (ok) sent++;
    }
    return sent;
  }

  /**
   * New terms of sale, for the subscribers the lifecycle sequence skips:
   * no athlete profile, or an onboarding left unfinished. The same notice,
   * owed under the same conditions (a paid period that began under the
   * earlier version).
   */
  async sendTermsNotices(now: Date): Promise<number> {
    // Deployed ahead of the day it is dated: not online for anyone yet
    if (now < TERMS_OF_SALE_SINCE) return 0;
    const subscribers = await this.prisma.subscription.findMany({
      where: {
        plan: { in: PAID_PLANS },
        currentPeriodStart: { lt: TERMS_OF_SALE_SINCE },
        // A one-time payment renews nothing: no later version governs it
        OR: [
          { billingInterval: null },
          { billingInterval: { not: BillingInterval.once } },
        ],
        user: {
          OR: [{ onboardingCompleted: false }, { athlete: { is: null } }],
          lifecycleEmails: {
            none: {
              kind: LifecycleEmailKind.TERMS_UPDATED,
              ref: TERMS_OF_SALE_VERSION,
            },
          },
        },
      },
      include: {
        user: {
          select: {
            userId: true,
            email: true,
            firstName: true,
            language: true,
          },
        },
      },
    });

    let sent = 0;
    for (const { user, ...subscription } of subscribers) {
      if (!this.subscriptions.isEntitled(subscription, now)) continue;
      const ok = await this.send(
        user,
        LifecycleEmailKind.TERMS_UPDATED,
        TERMS_OF_SALE_VERSION,
        now,
        (base, link) =>
          buildTermsUpdatedEmail({
            ...base,
            since: TERMS_OF_SALE_SINCE,
            // ConfigService may hand back the raw string of process.env
            termsAtCheckout:
              String(this.config.get('STRIPE_CHECKOUT_TERMS_CONSENT')) ===
              'true',
            termsUrl: link(termsOfSaleUrl(base.language)),
            subscriptionUrl: link(
              `${this.appUrl()}/dashboard/settings?tab=subscription`,
            ),
          }),
      );
      if (ok) sent++;
    }
    return sent;
  }

  /**
   * A renewal Stripe could not charge. One email per invoice, whatever the
   * number of attempts Stripe then makes on it.
   */
  @OnEvent(PaymentFailedEvent.SLUG)
  async onPaymentFailed(
    { payload }: PaymentFailedEvent,
    now = new Date(),
  ): Promise<boolean> {
    if (!this.transport.isEnabled()) return false;
    const user = await this.prisma.user.findUnique({
      where: { userId: payload.userId },
      select: { userId: true, email: true, firstName: true, language: true },
    });
    if (!user) return false;
    return this.send(
      user,
      LifecycleEmailKind.PAYMENT_FAILED,
      payload.invoiceId,
      now,
      (base, link) =>
        buildPaymentFailedEmail({
          ...base,
          subscriptionUrl: link(
            `${this.appUrl()}/dashboard/settings?tab=subscription`,
          ),
        }),
    );
  }

  /**
   * A store set to charge Supporter again to someone on a Coach plan: they
   * would pay twice, and only they can stop it. Once per renewal date.
   */
  @OnEvent(StoreStillRenewsEvent.SLUG)
  async onStoreStillRenews(
    { payload }: StoreStillRenewsEvent,
    now = new Date(),
  ): Promise<boolean> {
    if (!this.transport.isEnabled()) return false;
    const user = await this.prisma.user.findUnique({
      where: { userId: payload.userId },
      select: {
        userId: true,
        email: true,
        firstName: true,
        language: true,
        subscription: {
          select: {
            plan: true,
            cancelAtPeriodEnd: true,
            currentPeriodEnd: true,
          },
        },
      },
    });
    if (!user?.subscription) return false;
    const { cancelAtPeriodEnd, currentPeriodEnd } = user.subscription;
    const plan = PLAN_NAMES[user.subscription.plan];
    return this.send(
      user,
      LifecycleEmailKind.STORE_STILL_RENEWS,
      `${payload.store}:${renewalRef(payload.renewsAt)}`,
      now,
      (base) =>
        buildStoreStillRenewsEmail({
          ...base,
          plan,
          store: payload.store,
          renewsOn: payload.renewsAt,
          planEndsOn: cancelAtPeriodEnd ? currentPeriodEnd : null,
        }),
    );
  }

  /**
   * A payment page left unpaid: Stripe's link that reopens it. A commercial
   * email, so only to who asked for news (CNIL), once a month at most, and
   * not to who paid since from another page.
   */
  @OnEvent(CheckoutRecoverableEvent.SLUG)
  async onCheckoutRecoverable(
    { payload }: CheckoutRecoverableEvent,
    now = new Date(),
  ): Promise<boolean> {
    if (!this.transport.isEnabled()) return false;
    const user = await this.prisma.user.findUnique({
      where: { userId: payload.userId },
      select: {
        userId: true,
        email: true,
        firstName: true,
        language: true,
        emailNewsConsentAt: true,
        subscription: true,
      },
    });
    if (!user?.emailNewsConsentAt) return false;
    if (
      user.subscription &&
      user.subscription.plan !== SubscriptionPlan.FREE &&
      this.subscriptions.isEntitled(user.subscription, now)
    ) {
      return false;
    }
    return this.send(
      user,
      LifecycleEmailKind.CHECKOUT_RECOVERY,
      now.toISOString().slice(0, 7),
      now,
      // Stripe's own link, left as it is: it must not gain parameters
      (base) =>
        buildCheckoutRecoveryEmail({
          ...base,
          recoveryUrl: payload.recoveryUrl,
        }),
    );
  }

  private appUrl(): string {
    return this.config.get('APP_URL').replace(/\/$/, '');
  }

  /** Claims the (user, kind, ref) row, then sends: never twice */
  private async send(
    user: Recipient,
    kind: LifecycleEmailKind,
    ref: string,
    now: Date,
    build: (
      base: {
        language: EmailLanguage;
        name?: string;
        signature: string;
        footer: EmailFooter;
      },
      link: (url: string) => string,
    ) => LifecycleEmail,
  ): Promise<boolean> {
    // The API and the worker both run this job: the unique row decides
    const claim = await this.prisma.lifecycleEmail
      .create({
        data: { userId: user.userId, kind, ref, sentAt: now },
        select: { lifecycleEmailId: true },
      })
      .catch((error: unknown) => {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          return null;
        }
        throw error;
      });
    if (!claim) return false;

    try {
      const instance = this.config.get('EMAIL_FROM_NAME') || 'OpenAthlete';
      // A notice owed to a customer goes out even on an instance whose
      // owner signs no email in person
      const signature = this.config.get('EMAIL_SIGNATURE') || instance;
      const language = user.language as EmailLanguage;
      // About a subscription they pay for: no list to leave. The reminder
      // of an unpaid page is news, with its way out.
      const list = LIST_OF_KIND[kind];
      const lists = {
        secret: this.config.get('JWT_SECRET_KEY'),
        appUrl: this.appUrl(),
        apiUrl: (
          this.config.get('API_PUBLIC_URL') ?? `${this.appUrl()}/api`
        ).replace(/\/$/, ''),
      };
      const email = build(
        {
          language,
          name: user.firstName || undefined,
          signature,
          footer: list
            ? listFooter(lists, user.userId, list, language)
            : { kind: 'account' },
        },
        (url) => campaignLink(url, kind),
      );
      await this.transport.send({
        to: user.email,
        subject: email.subject,
        html: email.html,
        text: email.text,
        kind: `lifecycle_${kind}`,
        idempotencyKey: `openathlete-lifecycle-${claim.lifecycleEmailId}`,
        senderName: instance.includes(signature)
          ? instance
          : `${signature} · ${instance}`,
        ...(list && { headers: unsubscribeHeaders(lists, user.userId, list) }),
      });
      await this.analytics?.capture(
        user.userId,
        'lifecycle_email_sent',
        { kind },
        { uuid: stableUuid(`lifecycle_email:${claim.lifecycleEmailId}`) },
      );
      return true;
    } catch (error) {
      await this.prisma.lifecycleEmail.delete({
        where: { lifecycleEmailId: claim.lifecycleEmailId },
      });
      this.logger.error(
        `Could not send ${kind} to ${maskEmail(user.email)}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }
}
