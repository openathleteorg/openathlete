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
 * campaign does not count.
 */
export function showsSupportCampaignBanner(
  window: SupportCampaignWindow | null,
  today: string,
  dismissedOn: string | null,
): boolean {
  const phase = supportCampaignPhase(window, today);
  if (!window || !phase) return false;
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
});

export type SupportCampaignDto = z.infer<typeof supportCampaignDtoSchema>;
