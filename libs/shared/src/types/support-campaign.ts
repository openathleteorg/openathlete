import { z } from 'zod';

/**
 * A support campaign of the hosted instance (December): for a few weeks,
 * the app asks more visibly, with the share of the running costs the
 * Supporters cover. Its window comes from SUPPORT_CAMPAIGN_START and
 * SUPPORT_CAMPAIGN_END, local days (YYYY-MM-DD) that each user lives in
 * their own time zone.
 */
export interface SupportCampaignWindow {
  /** First day, included */
  start: string;
  /** Last day, included */
  end: string;
}

/**
 * Days at the end of a campaign when a closed banner shows once more: with
 * an end on 31 December, from the 28th.
 */
export const SUPPORT_CAMPAIGN_LAST_DAYS = 4;

/**
 * Days into a campaign when its letter comes, in the app and by email: the
 * 15th for a campaign that starts on the 1st.
 */
export const SUPPORT_LETTER_AFTER_DAYS = 14;

/** The letter is for people who know the app: accounts at least this old */
export const SUPPORT_LETTER_MIN_ACCOUNT_AGE_DAYS = 30;

/**
 * The banner waits this long after sign-up: someone who just arrived, often
 * invited by their coach, has seen nothing yet worth supporting
 */
export const SUPPORT_BANNER_MIN_ACCOUNT_AGE_DAYS = 14;

/** The local day `days` before `today` */
function daysBefore(today: string, days: number): string {
  return new Date(Date.parse(`${today}T00:00:00Z`) - days * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

export const supportCampaignPhaseSchema = z.enum(['running', 'last-days']);
export type SupportCampaignPhase = z.infer<typeof supportCampaignPhaseSchema>;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function isDay(value: string | undefined): value is string {
  return (
    value !== undefined &&
    DAY.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
  );
}

/** The campaign's window, or null unless both days are set and in order. */
export function supportCampaignWindow(
  start: string | undefined,
  end: string | undefined,
): SupportCampaignWindow | null {
  if (!isDay(start) || !isDay(end) || start > end) return null;
  return { start, end };
}

/** The first of the campaign's last days */
export function supportCampaignLastDaysFrom(
  window: SupportCampaignWindow,
): string {
  const end = Date.parse(`${window.end}T00:00:00Z`);
  const from = new Date(
    end - (SUPPORT_CAMPAIGN_LAST_DAYS - 1) * 24 * 60 * 60 * 1000,
  )
    .toISOString()
    .slice(0, 10);
  // A campaign shorter than its last days has no first part
  return from < window.start ? window.start : from;
}

/** The first local day of the campaign's letter; null for a shorter campaign */
export function supportLetterFrom(
  window: SupportCampaignWindow,
): string | null {
  const from = new Date(
    Date.parse(`${window.start}T00:00:00Z`) +
      SUPPORT_LETTER_AFTER_DAYS * 24 * 60 * 60 * 1000,
  )
    .toISOString()
    .slice(0, 10);
  return from > window.end ? null : from;
}

/** Whether the campaign's letter is out on a local day, until the campaign ends */
export function supportLetterDue(
  window: SupportCampaignWindow | null,
  today: string,
): boolean {
  if (!window) return false;
  const from = supportLetterFrom(window);
  return from !== null && today >= from && today <= window.end;
}

/**
 * Whether someone is still to be shown the letter of this campaign: old
 * enough an account, and not seen it since the campaign began (a letter
 * seen during an earlier campaign does not count).
 */
export function owedSupportLetter(
  window: SupportCampaignWindow | null,
  today: string,
  account: {
    /** Local day the account was created */
    createdOn: string;
    /** Local day the letter was last seen; null: never */
    letterSeenOn: string | null;
  },
): boolean {
  if (!window || !supportLetterDue(window, today)) return false;
  if (
    account.createdOn > daysBefore(today, SUPPORT_LETTER_MIN_ACCOUNT_AGE_DAYS)
  ) {
    return false;
  }
  return account.letterSeenOn === null || account.letterSeenOn < window.start;
}

/** Where the campaign stands on a local day; null outside of it. */
export function supportCampaignPhase(
  window: SupportCampaignWindow | null,
  today: string,
): SupportCampaignPhase | null {
  if (!window || today < window.start || today > window.end) return null;
  return today >= supportCampaignLastDaysFrom(window) ? 'last-days' : 'running';
}

/**
 * Whether the campaign's banner shows on a local day to someone who closed
 * it on `dismissedOn` (null: never). Closed, it comes back once, for the
 * last days; closed again, it is gone. A banner closed during an earlier
 * campaign does not count. An account created on `createdOn` sees none in
 * its first days.
 */
export function showsSupportCampaignBanner(
  window: SupportCampaignWindow | null,
  today: string,
  dismissedOn: string | null,
  createdOn?: string,
): boolean {
  const phase = supportCampaignPhase(window, today);
  if (!window || !phase) return false;
  if (
    createdOn !== undefined &&
    createdOn > daysBefore(today, SUPPORT_BANNER_MIN_ACCOUNT_AGE_DAYS)
  ) {
    return false;
  }
  if (dismissedOn === null || dismissedOn < window.start) return true;
  return (
    phase === 'last-days' && dismissedOn < supportCampaignLastDaysFrom(window)
  );
}

/** What the app shows of a running campaign, decided by the server */
export const supportCampaignDtoSchema = z.object({
  phase: supportCampaignPhaseSchema,
  /**
   * Share of the running costs the Supporters cover, in whole percent (100:
   * covered). Null when the funding tiers are not configured.
   */
  coveragePercent: z.number().int().min(0).max(100).nullable(),
  /** The dashboard banner shows: not closed, or closed before the last days */
  banner: z.boolean(),
  /**
   * The campaign's letter, to show once in full screen: set from the day it
   * is out, for an account old enough that has not seen it. Null otherwise.
   */
  letter: z
    .object({
      /** Activities of the user this calendar year, as their time zone has it */
      activities: z.number().int().min(0),
      /** The year the letter asks for: the one after the campaign's */
      nextYear: z.number().int(),
    })
    .nullable(),
});

export type SupportCampaignDto = z.infer<typeof supportCampaignDtoSchema>;

/**
 * Moments the app proved useful, when a non-Supporter is shown one support
 * card outside of a campaign: the history came in, the 10th session went to
 * the watch, a month of regular training.
 */
export const supporterValueMomentSchema = z.enum([
  'import_done',
  'watch_sessions_10',
  'active_30d',
]);
export type SupporterValueMoment = z.infer<typeof supporterValueMomentSchema>;

/** The support card the app shows, decided by the server */
export const supporterValueCardDtoSchema = z.object({
  moment: supporterValueMomentSchema,
  /** As in the campaign: whole percent of the costs covered, or null */
  coveragePercent: z.number().int().min(0).max(100).nullable(),
});

export type SupporterValueCardDto = z.infer<typeof supporterValueCardDtoSchema>;
