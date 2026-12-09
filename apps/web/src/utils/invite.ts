import { ATTRIBUTION_PARAMS } from '@openathlete/shared';

import { getDefaultApiBaseUrl } from './capacitor';
import { copyToClipboard } from './clipboard';
import { getSelectedServerUrl } from './mobile-server';

/** The Today card stays away this long after it was closed or used */
export const INVITE_CARD_INTERVAL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Shown until the user closes it or invites someone, then not before 30
 * days. The date is the account's, so every device agrees.
 */
export function shouldShowInviteCard(
  dismissedAt: Date | string | null | undefined,
  now: Date,
): boolean {
  if (!dismissedAt) return true;
  return (
    now.getTime() - new Date(dismissedAt).getTime() >= INVITE_CARD_INTERVAL_MS
  );
}

/**
 * The website partner links lead to, or null where there is none to
 * advertise: a self-hosted build (no VITE_WEBSITE_URL) or a native app
 * pointed at another server, whose accounts the hosted site cannot know.
 */
export function partnerInviteWebsite(): string | null {
  const website = import.meta.env.VITE_WEBSITE_URL as string | undefined;
  const selected = getSelectedServerUrl();
  if (!website || (selected && selected !== getDefaultApiBaseUrl())) {
    return null;
  }
  return website;
}

/** The website with the partner campaign and the inviter's opaque code */
export function partnerInviteUrl(website: string, code: string): string {
  const url = new URL(website);
  url.searchParams.set(ATTRIBUTION_PARAMS.utmSource, 'referral');
  url.searchParams.set(ATTRIBUTION_PARAMS.utmCampaign, 'partner');
  url.searchParams.set(ATTRIBUTION_PARAMS.inviter, code);
  return url.toString();
}

/**
 * The system share sheet, or the clipboard where there is none (most
 * desktops) or it fails.
 */
export async function shareLink(data: {
  title: string;
  text: string;
  url: string;
}): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share(data);
      return 'shared';
    } catch (error) {
      // Closing the sheet is a choice, not a failure
      if (error instanceof DOMException && error.name === 'AbortError') {
        return 'cancelled';
      }
    }
  }
  return (await copyToClipboard(data.url)) ? 'copied' : 'failed';
}
