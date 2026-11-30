const DAY = 24 * 60 * 60 * 1000;

/**
 * Days before a yearly renewal the notice goes out. The law asks for it
 * between three months and one month before the last day to stop the
 * renewal: 45 days leaves two weeks of margin on a job that runs hourly.
 */
export const RENEWAL_NOTICE_DAYS = 45;

export interface RenewalNoticeState {
  now: Date;
  /** The day the yearly subscription renews */
  renewsAt: Date;
  /** The customer already asked for it to stop at the end of the period */
  cancelAtPeriodEnd: boolean;
  /** Renewal days (YYYY-MM-DD) a notice was already sent for */
  sentFor: string[];
}

/** The day of a renewal, as the notice records it: one notice a renewal */
export function renewalRef(renewsAt: Date): string {
  return renewsAt.toISOString().slice(0, 10);
}

/**
 * Whether the notice of a yearly renewal is owed now: within 45 days of
 * it, once per renewal, and to nobody who already cancelled. A notice
 * missed while email was off still goes out late: late is better than
 * never, and the renewal has not happened yet.
 */
export function renewalNoticeDue(state: RenewalNoticeState): boolean {
  if (state.cancelAtPeriodEnd) return false;
  const left = state.renewsAt.getTime() - state.now.getTime();
  if (left <= 0 || left > RENEWAL_NOTICE_DAYS * DAY) return false;
  return !state.sentFor.includes(renewalRef(state.renewsAt));
}
