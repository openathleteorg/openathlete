/**
 * PostHog event names and small helpers for `apps/web` product analytics.
 * Do not send PII, free-text prompts, or raw error messages — use codes only.
 *
 * Manual verification: PostHog → Live events while walking through:
 * onboarding, OAuth connect, calendar CRUD, AI dialogs, subscription, messages.
 *
 * The API sends what the browser cannot see, for users who consented:
 * account_created, activity_imported, provider_connection_lost,
 * athlete_invited, coach_invited, athlete_linked, coach_linked, checkout_started,
 * account_deleted, workout_sent_to_device, mcp_connected, ai_key_added,
 * ai_key_removed, lifecycle_email_sent. Billing facts go whatever the consent,
 * under the user id only: subscription_started, subscription_changed,
 * subscription_renewed, subscription_payment_failed,
 * subscription_cancel_scheduled, subscription_cancel_reverted,
 * subscription_canceled, subscription_refunded, ai_allowance_warning and
 * ai_allowance_exhausted. The funnels are in PostHog ("Churn
 * funnels" dashboard).
 *
 * OpenAthlete World's events (`world_*`) are listed in `world/analytics.ts`
 * ("OpenAthlete World" dashboard).
 *
 * Every event carries `platform` (web, ios, android), and `app_version` in the
 * native apps. Identified people carry roles, is_coach, plan, language,
 * onboarding_completed, acquisition_source and signed_up_at
 * (`analyticsPersonProperties`).
 */

export const AnalyticsEvent = {
  onboarding_started: 'onboarding_started',
  onboarding_step_viewed: 'onboarding_step_viewed',
  onboarding_step_completed: 'onboarding_step_completed',
  onboarding_step_skipped: 'onboarding_step_skipped',
  onboarding_completed: 'onboarding_completed',
  onboarding_abandoned: 'onboarding_abandoned',
  provider_connect_initiated: 'provider_connect_initiated',
  provider_connect_completed: 'provider_connect_completed',
  provider_connect_failed: 'provider_connect_failed',
  provider_sync_preference_changed: 'provider_sync_preference_changed',
  event_deleted: 'event_deleted',
  /** An "Add to OpenAthlete" link opened, then saved; only its `source` */
  competition_import_opened: 'competition_import_opened',
  competition_import_saved: 'competition_import_saved',
  event_duplicated: 'event_duplicated',
  event_template_saved: 'event_template_saved',
  activity_linked: 'activity_linked',
  ai_event_generation_opened: 'ai_event_generation_opened',
  ai_event_generation_succeeded: 'ai_event_generation_succeeded',
  ai_event_generation_failed: 'ai_event_generation_failed',
  ai_paywall_viewed: 'ai_paywall_viewed',
  /** Any paywall, with its reason and, for a locked feature, its key */
  paywall_viewed: 'paywall_viewed',
  /** A Supporter lock seen (once per screen and session), clicked, closed */
  supporter_gate_viewed: 'supporter_gate_viewed',
  supporter_gate_clicked: 'supporter_gate_clicked',
  supporter_gate_dismissed: 'supporter_gate_dismissed',
  supporter_nudge_viewed: 'supporter_nudge_viewed',
  supporter_nudge_clicked: 'supporter_nudge_clicked',
  /**
   * The offer's button, at the click and before any call: where the offer
   * was, the option and amount picked, and whether the terms were accepted
   */
  supporter_cta_clicked: 'supporter_cta_clicked',
  /** The Coach offer's button, with the same properties as the Supporter's */
  coach_cta_clicked: 'coach_cta_clicked',
  /**
   * The coach took their join link away: as a link, inside the ready-made
   * message, or through the share sheet (`method`), and from where (`source`)
   */
  join_link_copied: 'join_link_copied',
  /** Somebody signed out opened a coach's join link */
  join_page_viewed: 'join_page_viewed',
  /** A first step's button clicked, and whether it led to the demo athlete */
  coach_checklist_step_clicked: 'coach_checklist_step_clicked',
  /** A pasted list of athletes invited at once, with how many went out */
  athletes_invited_bulk: 'athletes_invited_bulk',
  /** The announcement of a trial that started on its own was shown */
  coach_trial_modal_viewed: 'coach_trial_modal_viewed',
  /** "See the plans" clicked from the trial's announcement or banner */
  coach_trial_plans_clicked: 'coach_trial_plans_clicked',
  subscription_manage_billing_opened: 'subscription_manage_billing_opened',
  subscription_checkout_failed: 'subscription_checkout_failed',
  messages_thread_created: 'messages_thread_created',
  messages_thread_deleted: 'messages_thread_deleted',
  messages_message_sent: 'messages_message_sent',
  activity_feedback_answered: 'activity_feedback_answered',
  activity_feedback_skipped: 'activity_feedback_skipped',
  ai_custom_instructions_saved: 'ai_custom_instructions_saved',
  calendar_feed_copied: 'calendar_feed_copied',
  /** Import from another platform: the funnel, each with its `source` */
  migration_opened: 'migration_opened',
  migration_source_chosen: 'migration_source_chosen',
  migration_uploaded: 'migration_uploaded',
  migration_confirmed: 'migration_confirmed',
  migration_undone: 'migration_undone',
  /** "Invite your coach" clicked, with its `source` (today, year_review) */
  invite_coach_clicked: 'invite_coach_clicked',
  /** The partner link went out: `source`, and `method` shared or copied */
  invite_partner_shared: 'invite_partner_shared',
  /**
   * A connector asked for in Settings > Connectors: `connector` (a listed
   * brand, or up to 60 chars typed when `custom`). Pie chart "Connector
   * requests" in PostHog
   */
  connector_requested: 'connector_requested',
} as const;

export type AnalyticsEventName =
  (typeof AnalyticsEvent)[keyof typeof AnalyticsEvent];

/** Where OAuth was started (stored before redirect). */
export type OauthConnectSource = 'onboarding' | 'settings';

// localStorage: the native apps open the consent page in the system browser
// and come back in a new session, which sessionStorage would not survive
const OAUTH_CONNECT_SOURCE_KEY = 'oa_ph_oauth_connect_source';
// A consent page left open longer than this no longer counts as the redirect
const OAUTH_CONNECT_SOURCE_TTL_MS = 60 * 60 * 1000;

function readOauthConnectSource(): {
  source: OauthConnectSource;
  at: number;
} | null {
  try {
    const raw = localStorage.getItem(OAUTH_CONNECT_SOURCE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { source?: unknown; at?: unknown };
    if (
      (parsed.source === 'onboarding' || parsed.source === 'settings') &&
      typeof parsed.at === 'number' &&
      Date.now() - parsed.at < OAUTH_CONNECT_SOURCE_TTL_MS
    ) {
      return { source: parsed.source, at: parsed.at };
    }
  } catch {
    // ignore
  }
  return null;
}

export function setOauthConnectSourceForRedirect(
  source: OauthConnectSource,
): void {
  try {
    localStorage.setItem(
      OAUTH_CONNECT_SOURCE_KEY,
      JSON.stringify({ source, at: Date.now() }),
    );
  } catch {
    // ignore quota / private mode
  }
}

export function consumeOauthConnectSource(): OauthConnectSource {
  const stored = readOauthConnectSource();
  try {
    localStorage.removeItem(OAUTH_CONNECT_SOURCE_KEY);
  } catch {
    // ignore
  }
  return stored?.source ?? 'settings';
}

/**
 * Whether the page is leaving for a provider's consent page right now: the
 * onboarding is not abandoned then, it comes back on the callback.
 */
export function isLeavingForOauth(withinMs = 30_000): boolean {
  const stored = readOauthConnectSource();
  return !!stored && Date.now() - stored.at < withinMs;
}

/** Stable code for PostHog breakdowns (no raw message). */
export function analyticsErrorCodeFromUnknown(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.length > 0 && msg.length < 80) {
      return msg.replaceAll(/\s+/g, '_').slice(0, 64);
    }
  }
  return 'unknown_error';
}
