import { z } from 'zod';

/**
 * Features that depend on the user's rights on an instance that sells
 * subscriptions. Without billing (self-hosted), every one of them is
 * available to everyone: featureAccess() returns early.
 *
 * Keys are stable: they reach PostHog, the paywall texts and the API errors.
 */
export enum Feature {
  /** Overlaying another period on the statistics ("Compare with") */
  STATISTICS_COMPARE = 'statistics-compare',
  /** The Lab: capacities, trends and records year by year */
  LAB = 'lab',
  /** Choosing the columns of the coach dashboard */
  COACH_COLUMNS = 'coach-columns',
  /** Setting one's own metric alert thresholds */
  COACH_THRESHOLDS = 'coach-thresholds',
  /** Comparing with the previous period, and athletes with each other */
  COACH_COMPARE = 'coach-compare',
  /** Writing to several people at once, now or at a set time */
  COACH_BROADCAST = 'coach-broadcast',
  /** More than one active (not archived) questionnaire */
  COACH_QUESTIONNAIRES = 'coach-questionnaires',
  /** Owning clubs: free for everyone now (see FEATURES) */
  CLUBS = 'clubs',
  /** Attaching images to notes and messages (storage costs) */
  IMAGES = 'images',
  /** Accent colour themes */
  THEMES = 'themes',
  /** OpenAthlete World: riding the island on a trainer */
  WORLD = 'world',
  /** Alerts when a metric leaves the athlete's own norm */
  COACH_AUTO_ALERTS = 'coach-auto-alerts',
  /** The "today" column and panel: who is fine, who to watch, why */
  COACH_READINESS = 'coach-readiness',
  /** Creating and changing one's own measurements */
  CUSTOM_METRICS = 'custom-metrics',
  /** Entering measurements for a whole group in one grid */
  COACH_BULK_MEASURES = 'coach-bulk-measures',
  /** An athlete's measurements and load on one screen */
  COACH_MONITORING_VIEW = 'coach-monitoring-view',
  /** The plans of two athletes next to each other, day against day */
  COACH_SIDE_BY_SIDE = 'coach-side-by-side',
  /** The AI's review of the athlete's week, every Sunday evening */
  AI_WEEKLY_REVIEW = 'ai-weekly-review',
  /** "Why this session?": the AI explains a planned session */
  AI_SESSION_EXPLANATION = 'ai-session-explanation',
  /** Sessions read from a screenshot or a pasted text, into one's calendar */
  AI_PLAN_IMPORT = 'ai-plan-import',
  /** What happened for an athlete since the coach's last digest */
  AI_ATHLETE_DIGEST = 'ai-athlete-digest',
  /** A plan pasted as text or a screenshot, into a coached athlete's calendar */
  AI_COACH_PLAN_PASTE = 'ai-coach-plan-paste',
  /** A reply drafted to an athlete's session feedback */
  AI_REPLY_DRAFT = 'ai-reply-draft',
  /** Notes about an athlete suggested from their exchanges */
  AI_NOTE_SUGGESTIONS = 'ai-note-suggestions',
  /** A night's heart rate curve over the sleep stages */
  SLEEP_NIGHTS = 'sleep-nights',
  /** The training check: is a runner getting fitter? */
  TRAINING_CHECK = 'training-check',
  /** The maps of the statistics: the tile explorer and the heatmap */
  ACTIVITY_MAPS = 'activity-maps',
  /** The library of training plans: saving a plan and applying it */
  TRAINING_PLANS = 'training-plans',
  /** Planning a run, a ride or a ski session on a route: of an earlier one, or one kept in My routes */
  TRAINING_ROUTES = 'training-routes',
}

/** Who gets a feature once its early access is over */
export type FeaturePerk = 'everyone' | 'supporter' | 'coachTools';

export interface FeatureRule {
  perk: FeaturePerk;
  /**
   * Supporter early access: the day the feature reached the hosted
   * instance (YYYY-MM-DD, UTC) and how long Supporters have it alone.
   * Remove the field once the feature is public (a test reminds).
   */
  earlyAccess?: { since: string; days?: number };
  /** What someone without the rights sees */
  teaser: 'preview' | 'locked-entry' | 'hidden';
  /**
   * False when the API cannot withhold the data, because a free view needs
   * it too (records, statistics of a period): the lock is in the app only.
   */
  serverEnforced: boolean;
}

export const EARLY_ACCESS_DEFAULT_DAYS = 30;

/** Days an early-access entry may stay in FEATURES after going public */
export const EARLY_ACCESS_CLEANUP_DAYS = 60;

/**
 * The AI assistants' day on the hosted instance (YYYY-MM-DD, UTC): set it
 * to the day of the deploy
 */
const AI_ASSISTANTS_RELEASE_DAY = '2026-12-14';

/** The monitoring tools' day on the hosted instance (YYYY-MM-DD, UTC) */
const MONITORING_RELEASE_DAY = '2026-12-11';

export const FEATURES: Record<Feature, FeatureRule> = {
  // Each period stays readable on its own: only the overlay is a perk, so
  // the statistics endpoints keep answering for any period
  [Feature.STATISTICS_COMPARE]: {
    perk: 'supporter',
    teaser: 'locked-entry',
    serverEnforced: false,
  },
  // terrain, cardiac-cost, durability and trends send a teaser; profile,
  // performance and records by year are computed in the app from the
  // records, which the free records page needs
  [Feature.LAB]: { perk: 'supporter', teaser: 'preview', serverEnforced: true },
  [Feature.COACH_COLUMNS]: {
    perk: 'coachTools',
    teaser: 'locked-entry',
    serverEnforced: true,
  },
  [Feature.COACH_THRESHOLDS]: {
    perk: 'coachTools',
    teaser: 'locked-entry',
    serverEnforced: true,
  },
  // The previous period is a parameter of the dashboard; comparing athletes
  // reads the dashboard rows the coach already has
  [Feature.COACH_COMPARE]: {
    perk: 'coachTools',
    teaser: 'locked-entry',
    serverEnforced: true,
  },
  [Feature.COACH_BROADCAST]: {
    perk: 'coachTools',
    teaser: 'locked-entry',
    serverEnforced: true,
  },
  [Feature.COACH_QUESTIONNAIRES]: {
    perk: 'coachTools',
    teaser: 'locked-entry',
    serverEnforced: true,
  },
  // Free for every owner since the Club plan: a club is limited by its
  // members, not by who owns it. The key stays for the apps already
  // installed, which read it from the API
  [Feature.CLUBS]: {
    perk: 'everyone',
    teaser: 'locked-entry',
    serverEnforced: false,
  },
  [Feature.IMAGES]: {
    perk: 'supporter',
    teaser: 'locked-entry',
    serverEnforced: true,
  },
  [Feature.THEMES]: {
    perk: 'supporter',
    teaser: 'locked-entry',
    serverEnforced: true,
  },
  // Free for everyone in the end: Supporters ride it first, for the three
  // months of the beta (2 December 2026 to 2 March 2027). `since` is the
  // day planned for the hosted instance: move it if the deploy moves
  [Feature.WORLD]: {
    perk: 'everyone',
    earlyAccess: { since: '2026-12-08', days: 90 },
    teaser: 'locked-entry',
    serverEnforced: true,
  },
  // The monitoring tools. `since` is the day planned for the hosted
  // instance: set it to the day of the deploy
  [Feature.COACH_AUTO_ALERTS]: {
    perk: 'coachTools',
    earlyAccess: { since: MONITORING_RELEASE_DAY },
    teaser: 'locked-entry',
    serverEnforced: true,
  },
  [Feature.COACH_READINESS]: {
    perk: 'coachTools',
    earlyAccess: { since: MONITORING_RELEASE_DAY },
    teaser: 'locked-entry',
    serverEnforced: true,
  },
  // Reading and entering values of an existing measurement is never locked
  [Feature.CUSTOM_METRICS]: {
    perk: 'coachTools',
    earlyAccess: { since: MONITORING_RELEASE_DAY },
    teaser: 'locked-entry',
    serverEnforced: true,
  },
  [Feature.COACH_BULK_MEASURES]: {
    perk: 'coachTools',
    earlyAccess: { since: MONITORING_RELEASE_DAY },
    teaser: 'locked-entry',
    serverEnforced: true,
  },
  [Feature.COACH_MONITORING_VIEW]: {
    perk: 'coachTools',
    earlyAccess: { since: MONITORING_RELEASE_DAY },
    teaser: 'locked-entry',
    serverEnforced: true,
  },
  // It reads and moves through the endpoints of each athlete's calendar, which
  // is free: they check the coach's rights on that athlete, not the plan
  [Feature.COACH_SIDE_BY_SIDE]: {
    perk: 'coachTools',
    earlyAccess: { since: '2027-01-02' },
    teaser: 'locked-entry',
    serverEnforced: false,
  },
  // The AI assistants. Which model runs them, and on whose key, is a matter
  // of Settings > AI, not of these rules. The athlete's are everyone's after
  // the early access; the coach's are tools of the Coach plans
  [Feature.AI_WEEKLY_REVIEW]: {
    perk: 'everyone',
    earlyAccess: { since: AI_ASSISTANTS_RELEASE_DAY },
    teaser: 'locked-entry',
    serverEnforced: true,
  },
  [Feature.AI_SESSION_EXPLANATION]: {
    perk: 'everyone',
    earlyAccess: { since: AI_ASSISTANTS_RELEASE_DAY },
    teaser: 'locked-entry',
    serverEnforced: true,
  },
  [Feature.AI_PLAN_IMPORT]: {
    perk: 'everyone',
    earlyAccess: { since: AI_ASSISTANTS_RELEASE_DAY },
    teaser: 'locked-entry',
    serverEnforced: true,
  },
  [Feature.AI_ATHLETE_DIGEST]: {
    perk: 'coachTools',
    earlyAccess: { since: AI_ASSISTANTS_RELEASE_DAY },
    teaser: 'locked-entry',
    serverEnforced: true,
  },
  [Feature.AI_COACH_PLAN_PASTE]: {
    perk: 'coachTools',
    earlyAccess: { since: AI_ASSISTANTS_RELEASE_DAY },
    teaser: 'locked-entry',
    serverEnforced: true,
  },
  [Feature.AI_REPLY_DRAFT]: {
    perk: 'coachTools',
    earlyAccess: { since: AI_ASSISTANTS_RELEASE_DAY },
    teaser: 'locked-entry',
    serverEnforced: true,
  },
  [Feature.AI_NOTE_SUGGESTIONS]: {
    perk: 'coachTools',
    earlyAccess: { since: AI_ASSISTANTS_RELEASE_DAY },
    teaser: 'locked-entry',
    serverEnforced: true,
  },
  // The nights are stored for everyone from the first day, so the curve is
  // there when it opens to all; get_metrics (MCP) is never locked
  [Feature.SLEEP_NIGHTS]: {
    perk: 'everyone',
    earlyAccess: { since: '2026-12-18' },
    teaser: 'locked-entry',
    serverEnforced: true,
  },
  // For everyone once the early access is over. `since` is the day of the
  // deploy: set it then
  [Feature.TRAINING_CHECK]: {
    perk: 'everyone',
    earlyAccess: { since: '2026-12-18' },
    teaser: 'hidden',
    serverEnforced: true,
  },
  // For everyone once the early access is over. `since` is the day of the
  // deploy: set it then
  [Feature.ACTIVITY_MAPS]: {
    perk: 'everyone',
    earlyAccess: { since: '2026-12-28' },
    teaser: 'hidden',
    serverEnforced: true,
  },
  // Adding, changing and applying a plan. Plans already on a calendar can
  // always be moved or removed, and importing a plan of the website stays
  // free, as before the library
  [Feature.TRAINING_PLANS]: {
    perk: 'everyone',
    earlyAccess: { since: '2026-12-23' },
    teaser: 'locked-entry',
    serverEnforced: true,
  },
  // Choosing a route and keeping new ones. One already in a session or kept can
  // always be seen and removed. `since` is the day of the deploy: set it then
  [Feature.TRAINING_ROUTES]: {
    perk: 'everyone',
    earlyAccess: { since: '2026-12-28' },
    teaser: 'locked-entry',
    serverEnforced: true,
  },
};

/** The rights featureAccess() weighs, from OfferEntitlements */
export interface FeaturePerks {
  supporterPerks: boolean;
  coachTools: boolean;
}

export const featureAccessReasonSchema = z.enum([
  /** Nothing is sold on this instance, or the feature is for everyone */
  'free',
  /** The user's rights include it */
  'perk',
  /**
   * Supporters only until availableToAllOn. For a coach tool: a Supporter
   * without the coach tools has it until then
   */
  'early-access',
  /** Needs a perk the user does not have */
  'locked',
]);

export type FeatureAccessReason = z.infer<typeof featureAccessReasonSchema>;

export const featureAccessDtoSchema = z.object({
  available: z.boolean(),
  reason: featureAccessReasonSchema,
  /** End of the early access (YYYY-MM-DD), when there is one */
  availableToAllOn: z.string().nullable(),
});

export type FeatureAccessDto = z.infer<typeof featureAccessDtoSchema>;

export const featureAccessMapSchema = z.record(
  z.nativeEnum(Feature),
  featureAccessDtoSchema,
);

export type FeatureAccessMap = Record<Feature, FeatureAccessDto>;

const DAY_MS = 24 * 60 * 60 * 1000;

function utcDay(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`Invalid feature date: ${value}`);
  }
  return Date.parse(`${value}T00:00:00Z`);
}

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * The first UTC day a feature in early access is available to all, or null
 * without early access.
 */
export function earlyAccessEnd(rule: FeatureRule): string | null {
  if (!rule.earlyAccess) return null;
  const days = rule.earlyAccess.days ?? EARLY_ACCESS_DEFAULT_DAYS;
  return isoDay(utcDay(rule.earlyAccess.since) + days * DAY_MS);
}

function hasPerk(perk: FeaturePerk, perks: FeaturePerks): boolean {
  if (perk === 'everyone') return true;
  return perk === 'supporter' ? perks.supporterPerks : perks.coachTools;
}

/**
 * Whether a user may use a feature. Pure: the API calls it with its own
 * clock and sends the result to the app, so a device's clock never decides.
 */
export function featureAccess(
  feature: Feature,
  context: { billingEnabled: boolean; perks: FeaturePerks; now: Date },
  registry: Record<string, FeatureRule> = FEATURES,
): FeatureAccessDto {
  const rule = registry[feature];
  const end = earlyAccessEnd(rule);
  const availableToAllOn =
    end !== null && context.now.getTime() < utcDay(end) ? end : null;

  if (!context.billingEnabled) {
    return { available: true, reason: 'free', availableToAllOn: null };
  }
  if (availableToAllOn) {
    // A coach tool is the Coach plans' from its first day: whoever holds
    // the coach tools has it, and nobody else is told of a day it opens to
    // all, since it never does. Supporters keep it for the early access
    if (rule.perk === 'coachTools') {
      if (context.perks.coachTools) {
        return { available: true, reason: 'perk', availableToAllOn: null };
      }
      if (!context.perks.supporterPerks) {
        return { available: false, reason: 'locked', availableToAllOn: null };
      }
    }
    return {
      available: context.perks.supporterPerks,
      reason: 'early-access',
      availableToAllOn,
    };
  }
  if (rule.perk === 'everyone') {
    return { available: true, reason: 'free', availableToAllOn: null };
  }
  return hasPerk(rule.perk, context.perks)
    ? { available: true, reason: 'perk', availableToAllOn: null }
    : { available: false, reason: 'locked', availableToAllOn: null };
}

/** featureAccess() for every feature, as the API sends it to the app */
export function featureAccessMap(context: {
  billingEnabled: boolean;
  perks: FeaturePerks;
  now: Date;
}): FeatureAccessMap {
  return Object.fromEntries(
    Object.values(Feature).map((feature) => [
      feature,
      featureAccess(feature, context),
    ]),
  ) as FeatureAccessMap;
}

/**
 * Early-access entries public for longer than EARLY_ACCESS_CLEANUP_DAYS:
 * their earlyAccess field should go.
 */
export function staleEarlyAccess(
  now: Date,
  registry: Record<string, FeatureRule> = FEATURES,
): string[] {
  return Object.entries(registry)
    .filter(([, rule]) => {
      const end = earlyAccessEnd(rule);
      return (
        end !== null &&
        now.getTime() >= utcDay(end) + EARLY_ACCESS_CLEANUP_DAYS * DAY_MS
      );
    })
    .map(([feature]) => feature);
}

/** Error code of a 403 the app turns into the paywall of `feature` */
export const FEATURE_LOCKED_ERROR = 'FEATURE_LOCKED';
