import { z } from 'zod';

import { WEB_OFFERS } from '../../entitlements';
import { Feature, featureAccessMapSchema } from '../../features';
import {
  billingIntervalSchema,
  billingProviderSchema,
  subscriptionPlanSchema,
  subscriptionStatusSchema,
} from '../../subscription.types';
import {
  supportCampaignDtoSchema,
  supporterValueCardDtoSchema,
} from '../../support-campaign';

/**
 * Current subscription DTO
 */
export const currentSubscriptionDtoSchema = z.object({
  subscriptionId: z.number(),
  plan: subscriptionPlanSchema,
  status: subscriptionStatusSchema,
  currentPeriodStart: z.date().nullable(),
  currentPeriodEnd: z.date().nullable(),
  trialEnd: z.date().nullable(),
  cancelAtPeriodEnd: z.boolean(),
  /** Billing interval of a Supporter subscription */
  billingInterval: billingIntervalSchema.nullable(),
  /** Price of its tier, in cents (VAT included); null on the free plan */
  amountCents: z.number().int().nullable(),
  /** ISO currency of amountCents, lowercase */
  currency: z.string().nullable(),
  /** The subscription gives its benefits now (paid and running) */
  entitled: z.boolean(),
  /**
   * The user has the Supporter perks now, whatever gives them (a paid
   * offer, a founder's rights): nothing is asked of them. `entitled` does
   * not tell: it is true of a running free plan too.
   */
  supporterPerks: z.boolean(),
  /** Subscribed before the tiered pricing: keeps their price and rights */
  isFounder: z.boolean(),
  /** Store billing the subscription; null on the free plan */
  provider: billingProviderSchema.nullable(),
  /**
   * Stripe bills this account: its invoices and payment method can be
   * opened. False for rights granted by hand, without a Stripe customer
   */
  stripeBilling: z.boolean(),
  /**
   * The price paid while a promotion code applies, and until when; null
   * without one. `amountCents` stays the price it renews at
   */
  discount: z
    .object({
      amountCents: z.number().int(),
      endsAt: z.coerce.date().nullable(),
    })
    .nullable(),
  /** Athletes the user may coach right now; null = unlimited */
  maxAthletes: z.number().nullable(),
  /**
   * Coaching on an instance that sells subscriptions; null where nothing is
   * sold and nothing is limited
   */
  coaching: z
    .object({
      /** Athletes followed individually, in a club or not: those the limit counts */
      athletes: z.number().int(),
      /**
       * Subscribed before Coach went on sale: unlimited athletes and the
       * coach tools for as long as that subscription runs
       */
      legacy: z.boolean(),
      /** Coach and Coach Pro can be bought on the web: Stripe has their prices */
      plansAvailable: z.boolean(),
      /**
       * The 30 days without a charge a first Coach plan starts with, once
       * per account: available, over, or running for those who had the
       * earlier trial without a card
       */
      trial: z.object({
        status: z.enum(['available', 'running', 'over']),
        endsAt: z.date().nullable(),
        /**
         * It started on its own, when an athlete joined beyond the free
         * limit, and the coach has not been told yet
         */
        unseen: z.boolean(),
      }),
      /**
       * End of the coach tools preview some coaches were given in December
       * 2026 (none starts any more); null for everyone else
       */
      previewEndsAt: z.date().nullable(),
      /**
       * Athletes who answered the coach while there was no room left: they
       * are linked once the coach's plan has room
       */
      waitingAthletes: z.number().int(),
    })
    .nullable(),
  /** The instance sells subscriptions (Stripe is configured) */
  billingEnabled: z.boolean(),
  /** The iOS app can sell subscriptions (App Store purchases are configured) */
  appStoreEnabled: z.boolean(),
  /** The Android app can sell subscriptions (Google Play is configured) */
  playStoreEnabled: z.boolean(),
  /**
   * The terms of sale are accepted on the Stripe payment page: the app asks
   * for no checkbox before sending the customer there
   */
  termsAtCheckout: z.boolean(),
  /**
   * A one-time Supporter payment can be taken on the web: Stripe has its
   * price. False until then, and on an instance without billing
   */
  oncePaymentAvailable: z.boolean(),
  /** The user agreed to appear on the Supporter wall of the website */
  showOnSupporterWall: z.boolean(),
  /** Name shown there instead of the first name */
  wallName: z.string().nullable(),
  /** Coaches, athletes and club members see the Supporter badge */
  showSupporterBadge: z.boolean(),
  /** What the user may use of FEATURES today, decided by the server's clock */
  features: featureAccessMapSchema,
  /**
   * The support campaign running today for this user; null outside of one,
   * for someone with Supporter rights and on an instance that sells nothing
   */
  supportCampaign: supportCampaignDtoSchema.nullable(),
  /**
   * The support card after a moment of value, outside of a campaign; null
   * when none is due, and always on an instance that sells nothing
   */
  supporterValueCard: supporterValueCardDtoSchema.nullable(),
});

/** Users one request about badges may name */
export const SUPPORTER_BADGES_MAX = 200;

export type CurrentSubscriptionDto = z.infer<
  typeof currentSubscriptionDtoSchema
>;

/** How many people are Supporters today, and the goal */
export const supporterCountDtoSchema = z.object({
  count: z.number().int().nonnegative(),
  goal: z.number().int().positive(),
});

export type SupporterCountDto = z.infer<typeof supporterCountDtoSchema>;

/** Show or hide the Supporter badge others see */
export const updateSupporterBadgeDtoSchema = z.object({ show: z.boolean() });
export type UpdateSupporterBadgeDto = z.infer<
  typeof updateSupporterBadgeDtoSchema
>;

/** Users to ask about, among those the requester sees in the app */
export const supporterBadgesQuerySchema = z.object({
  userIds: z
    .string()
    .transform((value) =>
      value
        .split(',')
        .map(Number)
        .filter((id) => Number.isInteger(id) && id > 0),
    )
    .pipe(z.array(z.number()).max(SUPPORTER_BADGES_MAX)),
});

/** Those of them who show the Supporter badge */
export const supporterBadgesDtoSchema = z.object({
  userIds: z.array(z.number().int()),
});
export type SupporterBadgesDto = z.infer<typeof supporterBadgesDtoSchema>;

/** Longest name a Supporter may show on the wall */
export const SUPPORTER_WALL_NAME_MAX_LENGTH = 30;

/**
 * What the public transparency page of the website reads. Strict: no
 * amount, no email and no full name may ever be added to it, since the
 * revenue and the funding thresholds stay private.
 */
export const transparencyDtoSchema = z
  .object({
    supporters: supporterCountDtoSchema,
    /**
     * Progress of each funding tier, in whole percent of its own step (from
     * the previous threshold to its own). Null when the thresholds are not
     * configured.
     */
    tiers: z.array(z.number().int().min(0).max(100)).max(5).nullable(),
    /** First names or chosen names of the Supporters who agreed, oldest first */
    wall: z.array(z.string()),
  })
  .strict();

export type TransparencyDto = z.infer<typeof transparencyDtoSchema>;

/** Appear on the Supporter wall, under a chosen name or the first name */
export const updateSupporterWallDtoSchema = z.object({
  show: z.boolean(),
  /** Empty or absent: the first name */
  name: z
    .string()
    .trim()
    .max(SUPPORTER_WALL_NAME_MAX_LENGTH)
    .nullable()
    .optional(),
});

export type UpdateSupporterWallDto = z.infer<
  typeof updateSupporterWallDtoSchema
>;

/**
 * Where an offer was shown, for the funnels: a short code of the app's own
 * ("paywall_dialog", "subscription_settings", "race_activity"), never text
 * typed by the user. It travels with the payment, so the server can say
 * which place led to it.
 */
export const offerSourceSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9_-]+$/);

/**
 * Create checkout session DTO
 */
export const createCheckoutSessionDtoSchema = z.object({
  /**
   * What is bought: Supporter when absent. Already subscribed: the offer to
   * move to, with proration
   */
  offer: z.enum(WEB_OFFERS).optional(),
  /** Interval and tier pick the offer's price */
  interval: billingIntervalSchema,
  /**
   * Price of the chosen tier of the offer for the interval, in cents.
   * Defaults to the lowest tier. Already subscribed: the tier to move to.
   */
  amountCents: z.number().int().positive().optional(),
  /**
   * The customer accepts the terms of sale and asks for the subscription to
   * start at once, within the withdrawal period. Required to subscribe,
   * unless the payment page asks for it (termsAtCheckout). Sent with a
   * change of tier or interval, it records that the customer confirmed it
   * under the terms in force.
   */
  acceptTerms: z.literal(true).optional(),
  successUrl: z.string().url(),
  cancelUrl: z.string().url(),
  /** The locked feature whose paywall led here, for the funnels */
  feature: z.nativeEnum(Feature).optional(),
  /** Where the offer was shown, for the funnels */
  source: offerSourceSchema.optional(),
});

export type CreateCheckoutSessionDto = z.infer<
  typeof createCheckoutSessionDtoSchema
>;

/**
 * Checkout session response DTO
 */
export const checkoutSessionResponseDtoSchema = z.object({
  sessionId: z.string(),
  url: z.string().url(),
});

export type CheckoutSessionResponseDto = z.infer<
  typeof checkoutSessionResponseDtoSchema
>;

/**
 * Invoice DTO
 */
export const invoiceDtoSchema = z.object({
  id: z.string(),
  amount: z.number(),
  currency: z.string(),
  status: z.string(),
  createdAt: z.date(),
  invoiceUrl: z.string().url().nullable(),
  invoicePdf: z.string().url().nullable(),
});

export type InvoiceDto = z.infer<typeof invoiceDtoSchema>;

/**
 * Customer portal response DTO
 */
export const customerPortalResponseDtoSchema = z.object({
  url: z.string().url(),
});

export type CustomerPortalResponseDto = z.infer<
  typeof customerPortalResponseDtoSchema
>;

/**
 * The UUID the iOS app passes to StoreKit as appAccountToken, so that the
 * App Store reports every purchase and renewal with the user it belongs to.
 */
export const appleAccountTokenDtoSchema = z.object({
  appAccountToken: z.string().uuid(),
});

export type AppleAccountTokenDto = z.infer<typeof appleAccountTokenDtoSchema>;

/**
 * A StoreKit 2 transaction as signed by the App Store (its
 * jwsRepresentation), sent by the iOS app after a purchase or a restore.
 */
export const appleTransactionDtoSchema = z.object({
  signedTransaction: z.string().min(1).max(20_000),
  /** After a purchase: the locked feature and the place that led to it */
  feature: z.nativeEnum(Feature).optional(),
  source: offerSourceSchema.optional(),
});

export type AppleTransactionDto = z.infer<typeof appleTransactionDtoSchema>;

/**
 * A Google Play purchase, sent by the Android app after buying or restoring:
 * the purchase token, which the API reads back from Google.
 */
export const googlePurchaseDtoSchema = z.object({
  purchaseToken: z.string().min(1).max(4_000),
  /** After a purchase: the locked feature and the place that led to it */
  feature: z.nativeEnum(Feature).optional(),
  source: offerSourceSchema.optional(),
});

export type GooglePurchaseDto = z.infer<typeof googlePurchaseDtoSchema>;

/**
 * A Real-time developer notification of Google Play, as Cloud Pub/Sub
 * pushes it: the notification itself is base64 JSON in `message.data`.
 */
export const googleNotificationDtoSchema = z.object({
  message: z.object({
    data: z.string().min(1).max(100_000),
    messageId: z.string().max(200).optional(),
  }),
  subscription: z.string().max(500).optional(),
});

export type GoogleNotificationDto = z.infer<typeof googleNotificationDtoSchema>;

/** An App Store Server Notification V2, as Apple posts it. */
export const appleNotificationDtoSchema = z.object({
  signedPayload: z.string().min(1).max(100_000),
});

export type AppleNotificationDto = z.infer<typeof appleNotificationDtoSchema>;
