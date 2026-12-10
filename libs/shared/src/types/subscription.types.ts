import { z } from 'zod';

/**
 * Subscription plans stored on a user's subscription. Everyone gets the full
 * app for free; Supporter funds the project. What each one gives is in
 * OFFERS (entitlements.ts).
 */
export enum SubscriptionPlan {
  FREE = 'FREE',
  SUPPORTER = 'SUPPORTER',
  /** Coaching up to 15 athletes, with the coach tools; sold on the web */
  COACH = 'COACH',
  /** Coaching without a limit of athletes; sold on the web */
  COACH_PRO = 'COACH_PRO',
}

/**
 * The plans someone pays for. All of them fund the project and give the
 * Supporter perks: where the code asks "is this a Supporter?", it means
 * one of these.
 */
export const PAID_PLANS = [
  SubscriptionPlan.SUPPORTER,
  SubscriptionPlan.COACH,
  SubscriptionPlan.COACH_PRO,
] as const;

export function isPaidPlan(plan: string | null | undefined): boolean {
  return (PAID_PLANS as readonly string[]).includes(plan ?? '');
}

/**
 * How a Supporter offer is billed: every month or year, or once, by a
 * single payment that buys a fixed time and never renews.
 */
export enum BillingInterval {
  MONTH = 'month',
  YEAR = 'year',
  ONCE = 'once',
}

/** The intervals of a subscription, which renews */
export const RECURRING_INTERVALS = [
  BillingInterval.MONTH,
  BillingInterval.YEAR,
] as const;

export type RecurringInterval = (typeof RECURRING_INTERVALS)[number];

/** Months of Supporter a one-time payment gives */
export const ONCE_PAYMENT_MONTHS = 12;

/** Store that bills a Supporter subscription. */
export enum BillingProvider {
  /** Stripe checkout, on the web */
  STRIPE = 'stripe',
  /** In-app purchase in the iOS app */
  APPLE = 'apple',
  /** In-app purchase in the Android app (Google Play Billing) */
  GOOGLE = 'google',
}

/** Bundle identifier of the iOS app, the only one selling through Apple. */
export const IOS_APP_BUNDLE_ID = 'org.openathlete';

/** Package name of the Android app, the only one selling through Google Play. */
export const ANDROID_APP_PACKAGE_NAME = 'org.openathlete';

/**
 * Subscription status
 */
export enum SubscriptionStatus {
  ACTIVE = 'active',
  CANCELED = 'canceled',
  PAST_DUE = 'past_due',
  TRIALING = 'trialing',
  INCOMPLETE = 'incomplete',
  INCOMPLETE_EXPIRED = 'incomplete_expired',
  UNPAID = 'unpaid',
}

/**
 * Version (date) of the terms of sale on the website. Change it with the
 * terms: each new subscription records the version its customer accepted.
 * The website shows it as the day of the last update; set it to the day
 * the version goes online, with TERMS_CHANGES_VERSION (API), just before
 * merging.
 */
export const TERMS_OF_SALE_VERSION = '2026-12-09';

/**
 * Where the count of Supporters is headed: enough to cover the costs and
 * give the project more time. Said in the app and in the Supporter email.
 */
export const SUPPORTER_GOAL = 100;

/**
 * Supporters from which the app shows the gauge towards the goal: a gauge
 * near empty says the project is fragile rather than inviting to join it.
 */
export const SUPPORTER_GAUGE_FROM = 25;

/**
 * AI features on the instance keys (hostedAi). Supporter perks and early
 * access are in FEATURES (features.ts).
 */
export enum FeatureName {
  AI_GENERATION = 'ai-generation',
  AI_RPE_QUESTIONS = 'ai-rpe-questions',
}

/**
 * Zod schema for subscription plan
 */
export const subscriptionPlanSchema = z.nativeEnum(SubscriptionPlan);

export const billingIntervalSchema = z.nativeEnum(BillingInterval);

export const billingProviderSchema = z.nativeEnum(BillingProvider);

/**
 * Zod schema for subscription status
 */
export const subscriptionStatusSchema = z.nativeEnum(SubscriptionStatus);

// DTOs are exported from ./dtos/subscription
