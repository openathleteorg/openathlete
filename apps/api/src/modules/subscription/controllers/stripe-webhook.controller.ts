import Stripe from 'stripe';

import {
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Logger,
  Optional,
  Post,
  RawBodyRequest,
  Req,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';

import { SubscriptionStatus } from '@openathlete/database';
import {
  ApiEnvSchemaType,
  BillingInterval,
  OFFERS,
  ONCE_PAYMENT_MONTHS,
  TERMS_OF_SALE_VERSION,
} from '@openathlete/shared';

import {
  CheckoutRecoverableEvent,
  PaymentFailedEvent,
  SendEmailEvent,
} from 'src/events';
import {
  AnalyticsService,
  stableUuid,
} from 'src/modules/analytics/analytics.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { ClubPlanService } from '../services/club-plan.service';
import {
  CLUB_KINDS,
  CLUB_PLAN_KIND,
  ONCE_PAYMENT_KIND,
  ORGANISATION_KIND,
  StripeService,
} from '../services/stripe.service';
import {
  OFFER_OF_PLAN,
  SubscriptionService,
  SubscriptionUserMissingError,
} from '../services/subscription.service';
import {
  billingEventProperties,
  coachTrialConverted,
} from '../subscription-events';

@ApiTags('Subscription')
@SkipThrottle()
@Controller('subscription/webhook')
export class StripeWebhookController {
  private readonly logger = new Logger(StripeWebhookController.name);

  constructor(
    private readonly stripeService: StripeService,
    private readonly subscriptionService: SubscriptionService,
    private readonly prisma: PrismaService,
    private readonly eventEmitter: EventEmitter2,
    private readonly configService: ConfigService<ApiEnvSchemaType, true>,
    private readonly clubPlans: ClubPlanService,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Stripe webhook endpoint',
    description:
      "Receives and processes webhook events from Stripe. This endpoint verifies the webhook signature using the Stripe webhook secret to ensure the request is authentic and hasn't been tampered with. The raw request body is required for signature verification. After verification, the event is processed based on its type:\n\n" +
      '**Handled Events:**\n' +
      '- `checkout.session.completed`: Records the Supporter subscription after a successful Stripe checkout (user ID from the customer metadata, billing interval and periods from Stripe) and sends a confirmation email.\n' +
      '- `customer.subscription.updated`: Updates the subscription status, billing interval, billing periods and cancellation status.\n' +
      '- `customer.subscription.deleted`: Marks the subscription as canceled when Stripe deletes it. Updates the subscription status to canceled.\n' +
      '- `checkout.session.completed` in payment mode, and `checkout.session.async_payment_succeeded`: a one-time Supporter payment, once paid, adds its months to the user. Each session counts once.\n' +
      '- `checkout.session.async_payment_failed`: reports the bank debit of a one-time payment that did not settle.\n' +
      '- `charge.refunded`: a one-time payment refunded in full loses its months; a partial refund changes nothing.\n' +
      '- `checkout.session.expired`: a payment page left unpaid, reported for the funnels (`checkout_abandoned`); its recovery link is emailed once a month at most, to users who asked for news only.\n' +
      '- `invoice.payment_failed`: a renewal that could not be charged is reported, and the user is emailed once per invoice to update their card.\n' +
      '- `invoice.paid`: Logs payment confirmation.\n' +
      "- The same events for a club's Club plan (session and subscription marked `club_plan`) save the plan of the club, not a subscription of the member who paid.\n\n" +
      '**Security:** The endpoint verifies the Stripe signature header to ensure requests are authentic. Invalid signatures are rejected and logged. The endpoint returns 200 OK to acknowledge receipt, even if the event type is unhandled, to prevent Stripe from retrying the webhook.',
  })
  @ApiHeader({
    name: 'stripe-signature',
    description:
      'Stripe webhook signature header used to verify the request authenticity. Must be provided by Stripe when sending webhook events.',
    required: true,
    example: 't=1234567890,v1=abc123def456...',
  })
  @ApiResponse({
    status: 200,
    description:
      'Webhook received and processed successfully (or event type unhandled)',
    schema: {
      type: 'object',
      properties: {
        received: {
          type: 'boolean',
          example: true,
        },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description:
      'Bad request - webhook payload missing or signature verification failed',
  })
  async handleWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature: string,
  ) {
    const payload = req.rawBody;

    if (!payload) {
      this.logger.error('Webhook payload is missing');
      return;
    }

    let event: Stripe.Event;

    try {
      event = this.stripeService.verifyWebhookSignature(payload, signature);
    } catch (error) {
      this.logger.error(`Webhook signature verification failed: ${error}`);
      return;
    }

    this.logger.log(`Received webhook event: ${event.type}`);

    try {
      switch (event.type) {
        case 'checkout.session.completed': {
          const session = event.data.object as Stripe.Checkout.Session;
          await this.handleCheckoutSessionCompleted(
            session,
            event.id,
            event.created,
          );
          break;
        }

        // A one-time payment by bank debit settles days after the checkout
        case 'checkout.session.async_payment_succeeded': {
          const session = event.data.object as Stripe.Checkout.Session;
          await this.handleCheckoutSessionCompleted(
            session,
            event.id,
            event.created,
          );
          break;
        }

        // Left unpaid: Stripe expires the session a day after it opened
        case 'checkout.session.expired': {
          const session = event.data.object as Stripe.Checkout.Session;
          this.reportAbandonedCheckout(session, event.id);
          this.offerRecovery(session);
          break;
        }

        case 'checkout.session.async_payment_failed': {
          const session = event.data.object as Stripe.Checkout.Session;
          await this.reportForCustomer(
            session.customer,
            'subscription_payment_failed',
            event.id,
            {
              amount: (session.amount_total ?? 0) / 100,
              currency: session.currency,
              interval: BillingInterval.ONCE,
            },
          );
          break;
        }

        case 'customer.subscription.updated': {
          const subscription = event.data.object as Stripe.Subscription;
          await this.handleSubscriptionUpdated(subscription, event.id);
          break;
        }

        case 'customer.subscription.deleted': {
          const subscription = event.data.object as Stripe.Subscription;
          await this.handleSubscriptionDeleted(subscription, event.id);
          break;
        }

        case 'invoice.paid': {
          const invoice = event.data.object as Stripe.Invoice;
          await this.handleInvoicePaid(invoice, event.id);
          break;
        }

        case 'invoice.payment_failed': {
          const invoice = event.data.object as Stripe.Invoice;
          const subscription = await this.reportForCustomer(
            invoice.customer,
            'subscription_payment_failed',
            event.id,
            {
              attempt: invoice.attempt_count,
              amount: invoice.amount_due / 100,
              currency: invoice.currency,
            },
          );
          // A first invoice fails on the payment page, in front of the
          // customer; a renewal fails unseen, so they are told by email
          if (
            subscription &&
            invoice.billing_reason !== 'subscription_create'
          ) {
            this.eventEmitter.emit(
              PaymentFailedEvent.SLUG,
              new PaymentFailedEvent({
                userId: subscription.userId,
                invoiceId: invoice.id,
              }),
            );
          }
          break;
        }

        case 'charge.refunded': {
          const charge = event.data.object as Stripe.Charge;
          await this.handleOncePaymentRefunded(charge, event.id, event.created);
          await this.reportForCustomer(
            charge.customer,
            'subscription_refunded',
            event.id,
            { amount: charge.amount_refunded / 100, currency: charge.currency },
          );
          break;
        }

        default:
          this.logger.log(`Unhandled event type: ${event.type}`);
      }
    } catch (error) {
      this.logger.error(`Error handling webhook ${event.type}: ${error}`);
      throw error;
    }
  }

  private async handleCheckoutSessionCompleted(
    session: Stripe.Checkout.Session,
    eventId: string,
    /** When Stripe saw the checkout complete, in seconds */
    eventCreated: number,
  ) {
    // Paid by a club, for the club: never a subscription of who paid
    if (CLUB_KINDS.includes(session.metadata?.kind ?? '')) {
      await this.clubPlans.checkoutCompleted(session, eventId, eventCreated);
      return;
    }
    const once =
      session.mode === 'payment' &&
      session.metadata?.kind === ONCE_PAYMENT_KIND;
    if (session.mode !== 'subscription' && !once) {
      return;
    }
    // A bank debit not settled yet: async_payment_succeeded will tell
    if (once && session.payment_status !== 'paid') {
      this.logger.log(
        `One-time payment ${session.id} is not paid yet (${session.payment_status})`,
      );
      return;
    }

    const customerId = session.customer as string;
    const subscriptionId = session.subscription as string;

    if (!customerId || (!once && !subscriptionId)) {
      this.logger.error(
        `Missing customer or subscription ID in checkout session: ${session.id}`,
      );
      return;
    }

    // Get user ID from customer metadata
    const customer =
      await this.stripeService['stripe'].customers.retrieve(customerId);
    if (customer.deleted || !('metadata' in customer)) {
      this.logger.error(`Customer not found or deleted: ${customerId}`);
      return;
    }

    const userId = customer.metadata?.userId;
    if (!userId) {
      this.logger.error(`Missing userId in customer metadata: ${customerId}`);
      return;
    }

    const numericUserId = Number.parseInt(userId, 10);
    if (!Number.isInteger(numericUserId) || numericUserId <= 0) {
      this.logger.error(
        `Invalid userId in customer metadata: ${userId} (session ${session.id})`,
      );
      return;
    }

    let saved;
    try {
      if (once) {
        const granted = await this.subscriptionService.addOncePayment(
          {
            userId: numericUserId,
            customerId,
            checkoutSessionId: session.id,
            paymentIntentId:
              typeof session.payment_intent === 'string'
                ? session.payment_intent
                : (session.payment_intent?.id ?? null),
            amountCents: session.amount_total ?? 0,
            currency: session.currency ?? 'eur',
            months: Number(session.metadata?.months) || ONCE_PAYMENT_MONTHS,
            ...this.termsOf(session, eventCreated),
          },
          new Date(eventCreated * 1000),
        );
        // Stripe tells of a paid session more than once: it counted already
        if (!granted.added) return;
        saved = granted.subscription;
      } else {
        saved = await this.subscriptionService.createSubscriptionFromCheckout(
          numericUserId,
          customerId,
          subscriptionId,
        );
      }
    } catch (e) {
      if (e instanceof SubscriptionUserMissingError) {
        this.logger.error(
          `checkout.session.completed: no DB user for Stripe metadata userId=${numericUserId} session=${session.id} customer=${customerId}`,
        );
        return;
      }
      throw e;
    }

    this.logger.log(`Supporter subscription created for user ${userId}`);

    // Ticked on the payment page: keep the proof on the subscription, as
    // the app's own checkbox does (a one-time payment keeps it in its row)
    if (!once && session.consent?.terms_of_service === 'accepted') {
      await this.stripeService.recordTermsAcceptance(
        subscriptionId,
        new Date(eventCreated * 1000),
      );
    }

    this.analytics?.send(
      numericUserId,
      'subscription_started',
      {
        ...billingEventProperties(saved),
        // Where the offer was shown and the lock that led to it, as the
        // checkout session carries them
        source: session.metadata?.source ?? null,
        feature: session.metadata?.feature ?? null,
      },
      {
        uuid: stableUuid(eventId),
        set: { plan: saved.plan, store: 'stripe' },
      },
    );

    // The trial did its job: the coach it let in now pays for the plan.
    // Days without a charge are no payment yet: see the first charge
    if (
      coachTrialConverted(saved) &&
      saved.status !== SubscriptionStatus.trialing
    ) {
      this.analytics?.send(
        numericUserId,
        'coach_trial_converted',
        billingEventProperties(saved),
        { uuid: stableUuid(`coach_trial_converted:${eventId}`) },
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { userId: numericUserId },
      select: { email: true, firstName: true },
    });

    if (user?.email) {
      const appUrl = this.configService.get('APP_URL');
      this.eventEmitter.emit(
        SendEmailEvent.SLUG,
        new SendEmailEvent({
          type: 'subscription-confirmation',
          to: user.email,
          params: {
            name: user.firstName || undefined,
            subscription_settings_url: `${appUrl}/dashboard/settings?tab=subscription`,
            amount_cents: saved.amountCents ?? undefined,
            interval: saved.billingInterval ?? undefined,
            offer: OFFER_OF_PLAN[saved.plan] as
              'SUPPORTER' | 'COACH' | 'COACH_PRO',
            athlete_limit:
              OFFERS[OFFER_OF_PLAN[saved.plan]].maxCoachedAthletes ?? undefined,
            // A one-time payment has an end, and nothing to cancel
            ends_at: once ? saved.currentPeriodEnd?.toISOString() : undefined,
            // Days without a charge: the day of the first one
            first_charge_at:
              saved.status === SubscriptionStatus.trialing
                ? saved.trialEnd?.toISOString()
                : undefined,
          },
        }),
      );
    }
  }

  /**
   * A payment page left without paying, reported from here: the app's own
   * event depended on the browser's analytics consent and on PostHog
   * having started before the return from Stripe, and almost never came.
   */
  private reportAbandonedCheckout(
    session: Stripe.Checkout.Session,
    eventId: string,
  ) {
    const metadata = session.metadata ?? {};
    const userId = Number(metadata.user_id);
    if (!Number.isInteger(userId) || userId <= 0) return;
    const club = metadata.kind === CLUB_PLAN_KIND;
    const organisation = metadata.kind === ORGANISATION_KIND;
    this.analytics?.send(
      userId,
      'checkout_abandoned',
      {
        offer: club
          ? 'CLUB'
          : organisation
            ? 'ORGANISATION'
            : (metadata.offer ?? null),
        interval: club ? 'year' : (metadata.interval ?? null),
        amount_cents: Number(metadata.amount_cents) || null,
        source: metadata.source ?? null,
        feature: metadata.feature ?? null,
      },
      { uuid: stableUuid(`checkout_abandoned:${eventId}`) },
    );
  }

  /**
   * Hands the link that reopens an unpaid payment page to who writes the
   * reminder. A reopened page that expires again is left alone.
   */
  private offerRecovery(session: Stripe.Checkout.Session) {
    const recoveryUrl = session.after_expiration?.recovery?.url;
    const userId = Number(session.metadata?.user_id);
    if (!recoveryUrl || session.recovered_from) return;
    if (!Number.isInteger(userId) || userId <= 0) return;
    this.eventEmitter.emit(
      CheckoutRecoverableEvent.SLUG,
      new CheckoutRecoverableEvent({ userId, recoveryUrl }),
    );
  }

  /**
   * The terms of sale a one-time payment was made under: accepted on the
   * payment page (Stripe's consent, dated by the event) or in the app
   * before it (the session's metadata).
   */
  private termsOf(session: Stripe.Checkout.Session, eventCreated: number) {
    if (session.consent?.terms_of_service === 'accepted') {
      return {
        termsOfSaleVersion: TERMS_OF_SALE_VERSION,
        termsAcceptedAt: new Date(eventCreated * 1000),
      };
    }
    const at = session.metadata?.terms_accepted_at;
    return {
      termsOfSaleVersion: session.metadata?.terms_of_sale_version ?? null,
      termsAcceptedAt:
        at && !Number.isNaN(Date.parse(at)) ? new Date(at) : null,
    };
  }

  /**
   * A one-time payment refunded in full: its months are taken back. A
   * partial refund is left alone (a gesture, or a withdrawal refunded
   * pro rata, whose support is then ended by hand), and so is the charge
   * of a subscription, which Stripe ends by its own events.
   */
  private async handleOncePaymentRefunded(
    charge: Stripe.Charge,
    eventId: string,
    eventCreated: number,
  ) {
    if (!charge.refunded || charge.amount_refunded < charge.amount) return;
    const paymentIntentId =
      typeof charge.payment_intent === 'string'
        ? charge.payment_intent
        : charge.payment_intent?.id;
    if (!paymentIntentId) return;
    const refunded = await this.subscriptionService.refundOncePayment(
      paymentIntentId,
      new Date(eventCreated * 1000),
    );
    if (!refunded) return;
    this.logger.log(
      `One-time payment ${paymentIntentId} refunded: its months are taken back`,
    );
    if (refunded.ended) {
      this.analytics?.send(
        refunded.subscription.userId,
        'subscription_canceled',
        {
          ...billingEventProperties(refunded.subscription),
          reason: 'refunded',
        },
        { uuid: stableUuid(`${eventId}:ended`), set: { plan: 'FREE' } },
      );
    }
  }

  private async handleSubscriptionUpdated(
    subscription: Stripe.Subscription,
    eventId: string,
  ) {
    if (await this.clubPlans.isClubPlan(subscription)) {
      await this.clubPlans.subscriptionChanged(subscription, eventId);
      return;
    }
    try {
      const previous = await this.prisma.subscription.findUnique({
        where: { stripeSubscriptionId: subscription.id },
        select: {
          cancelAtPeriodEnd: true,
          amountCents: true,
          billingInterval: true,
          status: true,
        },
      });
      const updated =
        await this.subscriptionService.updateSubscriptionFromWebhook(
          subscription,
        );
      // Also catches cancellations made in the Stripe portal
      if (
        previous &&
        previous.cancelAtPeriodEnd !== updated.cancelAtPeriodEnd
      ) {
        this.analytics?.send(
          updated.userId,
          updated.cancelAtPeriodEnd
            ? 'subscription_cancel_scheduled'
            : 'subscription_cancel_reverted',
          billingEventProperties(updated),
          { uuid: stableUuid(eventId) },
        );
      }
      // The first charge after the days without one: the coach stays
      if (
        previous?.status === SubscriptionStatus.trialing &&
        updated.status === SubscriptionStatus.active &&
        coachTrialConverted(updated)
      ) {
        this.analytics?.send(
          updated.userId,
          'coach_trial_converted',
          billingEventProperties(updated),
          { uuid: stableUuid(`coach_trial_converted:${eventId}`) },
        );
      }
      // Tier or interval changes from the portal; the app's own are sent
      // when it makes them
      if (
        previous?.amountCents != null &&
        (previous.amountCents !== updated.amountCents ||
          previous.billingInterval !== updated.billingInterval)
      ) {
        this.analytics?.send(
          updated.userId,
          'subscription_changed',
          {
            ...billingEventProperties(updated),
            previous_amount_cents: previous.amountCents,
            previous_interval: previous.billingInterval,
          },
          { uuid: stableUuid(eventId) },
        );
      }
    } catch (e) {
      if (e instanceof SubscriptionUserMissingError) {
        this.logger.error(
          `customer.subscription.updated: user missing for Stripe subscription ${subscription.id}: ${e.message}`,
        );
        return;
      }
      throw e;
    }
    this.logger.log(`Subscription updated: ${subscription.id}`);
  }

  private async handleSubscriptionDeleted(
    subscription: Stripe.Subscription,
    eventId: string,
  ) {
    if (await this.clubPlans.isClubPlan(subscription)) {
      await this.clubPlans.subscriptionChanged(subscription, eventId);
      return;
    }
    try {
      const ended =
        await this.subscriptionService.updateSubscriptionFromWebhook(
          subscription,
        );
      // Heard of late, after a one-time payment or a new subscription took
      // over: nothing ended
      if (this.subscriptionService.isRunningOncePayment(ended)) return;
      if (ended.stripeSubscriptionId !== subscription.id) return;
      this.analytics?.send(
        ended.userId,
        'subscription_canceled',
        billingEventProperties(ended),
        { uuid: stableUuid(eventId), set: { plan: 'FREE' } },
      );
    } catch (e) {
      if (e instanceof SubscriptionUserMissingError) {
        this.logger.error(
          `customer.subscription.deleted: user missing for Stripe subscription ${subscription.id}: ${e.message}`,
        );
        return;
      }
      throw e;
    }
    this.logger.log(`Subscription deleted: ${subscription.id}`);
  }

  private async handleInvoicePaid(invoice: Stripe.Invoice, eventId: string) {
    this.logger.log(`Invoice paid: ${invoice.id}`);
    // The first invoice is the checkout, already reported
    if (invoice.billing_reason === 'subscription_cycle') {
      await this.reportForCustomer(
        invoice.customer,
        'subscription_renewed',
        eventId,
        { paid_cents: invoice.amount_paid },
      );
    }
  }

  private async reportForCustomer(
    customer: string | Stripe.Customer | Stripe.DeletedCustomer | null,
    event: string,
    eventId: string,
    properties: Record<string, string | number | null>,
  ) {
    const stripeCustomerId =
      typeof customer === 'string' ? customer : customer?.id;
    if (!stripeCustomerId) return null;
    const subscription = await this.prisma.subscription.findUnique({
      where: { stripeCustomerId },
    });
    if (subscription) {
      this.analytics?.send(
        subscription.userId,
        event,
        { ...billingEventProperties(subscription), ...properties },
        { uuid: stableUuid(eventId) },
      );
    }
    return subscription;
  }
}
