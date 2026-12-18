import { SupportCampaignWindow, owedSupportLetter } from '@openathlete/shared';

import type { EmailList } from './unsubscribe-token';

export interface SupportLetterReader {
  /** Local day the account was created */
  createdOn: string;
  hasSupporterRights: boolean;
  /** Asked for news */
  newsConsent: boolean;
  /** Gets the monthly recap */
  emailRecap: boolean;
}

/**
 * Why someone does not get the campaign's letter by email, or the list
 * they get it from. Those who asked for news get it from that list; the
 * recap's subscribers from theirs, when the instance says so
 * (SUPPORT_LETTER_INCLUDE_RECAP).
 */
export type SupportLetterDelivery =
  | { list: EmailList; year: string }
  | {
      list: null;
      reason: 'no-campaign' | 'not-due' | 'supporter' | 'no-list';
    };

export function supportLetterDelivery(
  window: SupportCampaignWindow | null,
  today: string,
  reader: SupportLetterReader,
  includeRecap: boolean,
): SupportLetterDelivery {
  if (!window) return { list: null, reason: 'no-campaign' };
  // The email does not depend on the app having shown the letter
  const owed = owedSupportLetter(window, today, {
    createdOn: reader.createdOn,
    letterSeenOn: null,
  });
  if (!owed) return { list: null, reason: 'not-due' };
  if (reader.hasSupporterRights) return { list: null, reason: 'supporter' };
  const list: EmailList | null = reader.newsConsent
    ? 'news'
    : reader.emailRecap && includeRecap
      ? 'recap'
      : null;
  return list
    ? { list, year: window.start.slice(0, 4) }
    : { list: null, reason: 'no-list' };
}
