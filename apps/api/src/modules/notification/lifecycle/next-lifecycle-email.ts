import type {
  CoachCurrentTool,
  CoachTeamSize,
  LifecycleEmailKind,
  OnboardingPlatform,
} from '@openathlete/database';

import type { EmailList } from './unsubscribe-token';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** At most one email of the sequences every two days */
export const MIN_SPACING = 2 * DAY;
/** Sent between 8:00 and 20:59, the user's time */
export const FIRST_HOUR = 8;
export const LAST_HOUR = 20;

/** Activation emails go to new accounts only, not to everyone at launch */
const CONNECT_REMINDER_AFTER = DAY;
const CONNECT_REMINDER_UNTIL = 7 * DAY;
const CONNECT_QUESTION_AFTER = 4 * DAY;
const CONNECT_QUESTION_UNTIL = 14 * DAY;
const IMPORT_DONE_UNTIL = 30 * DAY;
const PLAN_NUDGE_AFTER_IMPORT = 7 * DAY;
/** A connection that broke longer ago than this is not news any more */
const CONNECTION_LOST_UNTIL = 60 * DAY;
const CANCELLATION_UNTIL = 14 * DAY;
/** The recap of a month goes out during the first week of the next */
const RECAP_LAST_DAY = 7;
const RECAP_MIN_ACTIVITIES = 4;
/** A one-time payment is announced as ending this long before it does */
export const ONCE_ENDING_NOTICE = 14 * DAY;
/** ...and its end is not news any more after this long */
const ONCE_ENDED_UNTIL = 14 * DAY;
const SUPPORTER_ASK_AFTER = 30 * DAY;
/** The one-time ask keeps away from the yearly letter for this long */
const SUPPORTER_ASK_AFTER_LETTER = 60 * DAY;
const SUPPORTER_ASK_MIN_ACTIVITIES = 20;
/** The coach's getting-started emails: day 1, day 3 and day 7 */
const COACH_START_AFTER = DAY;
const COACH_START_UNTIL = 7 * DAY;
const COACH_INVITE_AFTER_START = 2 * DAY;
const COACH_INVITE_UNTIL = 14 * DAY;
const COACH_QUESTION_AFTER_INVITE = 4 * DAY;
const COACH_QUESTION_UNTIL = 21 * DAY;

export interface LifecycleState {
  now: Date;
  /** The user's local hour and day of month */
  localHour: number;
  localDay: number;
  /** 0 for Sunday to 6 for Saturday, the user's time */
  localWeekday: number;
  createdAt: Date;
  emailTips: boolean;
  emailRecap: boolean;
  /** Gets the Monday email (WEEKLY_RECAP) */
  emailWeekly: boolean;
  newsConsent: boolean;
  /** The instance sells Supporter subscriptions */
  billingEnabled: boolean;
  isSupporter: boolean;
  /** Subscribed before the Supporter tiers, and still subscribed */
  isFounder: boolean;
  providers: {
    providerAccountId: number;
    status: 'active' | 'revoked';
    createdAt: Date;
    updatedAt: Date;
    fullImportCompletedAt: Date | null;
    disconnectedByUser: boolean;
    /** Garmin, connected through the app the instance is moving away from */
    needsReconnect?: boolean;
  }[];
  activityCount: number;
  plannedCount: number;
  hasUpcomingRace: boolean;
  /** Activities of the previous calendar month (UTC) */
  previousMonthActivityCount: number;
  /** That month, as YYYY-MM */
  previousMonth: string;
  /**
   * The version of the terms of sale to tell this subscriber about: set for
   * someone whose paid period began under an older version, null otherwise
   */
  termsUpdate: string | null;
  /** A Supporter subscription set to end, and since when */
  cancellation: { subscriptionId: number; at: Date } | null;
  /**
   * The one-time Supporter payment of the user, running or ended: nothing
   * renews it. `ranItsCourse` is false when a refund cut it short, which
   * is no occasion to thank for a year of support.
   */
  oncePayment: { endsAt: Date; ranItsCourse: boolean } | null;
  /**
   * The letter of the support campaign, when this person is to get it now:
   * the campaign's year, and the list they get it from. Null outside the
   * letter's days, for a recent account, for whoever has Supporter rights
   * and for whoever is on neither list.
   */
  supportLetter: { year: string; list: EmailList } | null;
  /** Has the athlete role: the watch emails are for them */
  trains: boolean;
  /** Set for a coach (COACH or BOTH), null otherwise */
  coach: {
    /** Athletes linked to them; a demo athlete or an invitation is none */
    athleteCount: number;
    teamSize: CoachTeamSize | null;
    tool: CoachCurrentTool | null;
    /** Asked the instance's team to move their team over */
    helpRequested: boolean;
  } | null;
  /** Where the onboarding was completed; null for older accounts */
  platform: OnboardingPlatform | null;
  /** The instance's team helps coaches move (MIGRATION_HELP_NOTIFY_EMAIL) */
  migrationHelp: boolean;
  sent: { kind: LifecycleEmailKind; ref: string; sentAt: Date }[];
}

/** What a coach's getting-started email says, beyond its fixed text */
export interface CoachEmailOptions {
  /** Signed up on a phone: planning is easier on a computer */
  computer: boolean;
  /** The team offers to do the move with them */
  help: boolean;
  /** ...and they have a team: the offer comes first, with their tool */
  team: boolean;
}

export function coachEmailOptions(state: LifecycleState): CoachEmailOptions {
  const help =
    state.migrationHelp && !!state.coach && !state.coach.helpRequested;
  return {
    computer: state.platform !== null && state.platform !== 'WEB',
    help,
    team:
      help &&
      (state.coach?.teamSize === 'FROM_6_TO_20' ||
        state.coach?.teamSize === 'OVER_20'),
  };
}

export interface NextEmail {
  kind: LifecycleEmailKind;
  ref: string;
  /** The list this copy goes to, when the kind has more than one */
  list?: EmailList;
}

/**
 * The next email of the onboarding, recap and news sequences for one user,
 * or null. Each email stops as soon as the user did what it asks.
 */
export function nextLifecycleEmail(state: LifecycleState): NextEmail | null {
  if (state.localHour < FIRST_HOUR || state.localHour > LAST_HOUR) {
    return null;
  }
  const now = state.now.getTime();
  const age = now - state.createdAt.getTime();
  const wasSent = (kind: LifecycleEmailKind, ref = '') =>
    state.sent.some((email) => email.kind === kind && email.ref === ref);
  const sentAt = (kind: LifecycleEmailKind) =>
    state.sent.find((email) => email.kind === kind)?.sentAt;

  const active = state.providers.filter((p) => p.status === 'active');

  // Alerts first, and whatever the spacing: they are about something that
  // stopped working, or is about to. This one whatever the lists: the
  // connection ends unless they make it again
  const reconnect = active.find(
    (p) =>
      p.needsReconnect &&
      !wasSent('GARMIN_RECONNECT', String(p.providerAccountId)),
  );
  if (reconnect) {
    return {
      kind: 'GARMIN_RECONNECT',
      ref: String(reconnect.providerAccountId),
    };
  }
  if (state.emailTips && active.length === 0) {
    const lost = state.providers.find(
      (p) =>
        p.status === 'revoked' &&
        !p.disconnectedByUser &&
        now - p.updatedAt.getTime() <= CONNECTION_LOST_UNTIL &&
        !wasSent('CONNECTION_LOST', String(p.providerAccountId)),
    );
    if (lost) {
      return { kind: 'CONNECTION_LOST', ref: String(lost.providerAccountId) };
    }
  }

  if (
    state.cancellation &&
    !state.isSupporter &&
    now - state.cancellation.at.getTime() <= CANCELLATION_UNTIL &&
    !wasSent('SUPPORTER_CANCELLED', String(state.cancellation.subscriptionId))
  ) {
    return {
      kind: 'SUPPORTER_CANCELLED',
      ref: String(state.cancellation.subscriptionId),
    };
  }

  // Customers are told about a change of their offer, whatever the lists
  if (
    state.billingEnabled &&
    state.isFounder &&
    state.isSupporter &&
    !wasSent('FOUNDER_ANNOUNCEMENT')
  ) {
    return { kind: 'FOUNDER_ANNOUNCEMENT', ref: '' };
  }

  // The terms promise this notice at least 30 days before the renewal the
  // new version governs: it does not wait for the spacing either
  if (
    state.billingEnabled &&
    state.isSupporter &&
    state.termsUpdate !== null &&
    !wasSent('TERMS_UPDATED', state.termsUpdate)
  ) {
    return { kind: 'TERMS_UPDATED', ref: state.termsUpdate };
  }

  // The end of a one-time payment: the terms promise the notice, and the
  // person must not find their perks gone without a word. The day it ends
  // is the ref, so a support extended since is announced again
  if (state.billingEnabled && state.oncePayment) {
    const { endsAt, ranItsCourse } = state.oncePayment;
    const left = endsAt.getTime() - now;
    const ref = endsAt.toISOString().slice(0, 10);
    if (
      left > 0 &&
      left <= ONCE_ENDING_NOTICE &&
      !wasSent('SUPPORTER_ONCE_ENDING', ref)
    ) {
      return { kind: 'SUPPORTER_ONCE_ENDING', ref };
    }
    if (
      left <= 0 &&
      -left <= ONCE_ENDED_UNTIL &&
      ranItsCourse &&
      !state.isSupporter &&
      !wasSent('SUPPORTER_ONCE_ENDED', ref)
    ) {
      return { kind: 'SUPPORTER_ONCE_ENDED', ref };
    }
  }

  const lastSent = Math.max(0, ...state.sent.map((e) => e.sentAt.getTime()));
  if (now - lastSent < MIN_SPACING) return null;

  // Never on the day of the Monday email
  const weeklyDay = state.emailWeekly && state.localWeekday === 1;

  // Once a year, and its days are few: before the tips and the recap
  if (
    state.billingEnabled &&
    state.supportLetter &&
    !state.isSupporter &&
    !weeklyDay &&
    !wasSent('SUPPORT_LETTER', state.supportLetter.year)
  ) {
    return {
      kind: 'SUPPORT_LETTER',
      ref: state.supportLetter.year,
      list: state.supportLetter.list,
    };
  }

  if (state.emailTips) {
    // A coach without athletes: how to start, until the first one joins
    const coach = state.coach;
    if (coach && coach.athleteCount === 0) {
      if (
        age >= COACH_START_AFTER &&
        age <= COACH_START_UNTIL &&
        !wasSent('COACH_START')
      ) {
        return { kind: 'COACH_START', ref: '' };
      }
      const startAt = sentAt('COACH_START');
      if (
        startAt &&
        now - startAt.getTime() >= COACH_INVITE_AFTER_START &&
        age <= COACH_INVITE_UNTIL &&
        !wasSent('COACH_INVITE')
      ) {
        return { kind: 'COACH_INVITE', ref: '' };
      }
      // It asks for a reply: only where someone reads them
      const inviteAt = sentAt('COACH_INVITE');
      if (
        state.migrationHelp &&
        inviteAt &&
        now - inviteAt.getTime() >= COACH_QUESTION_AFTER_INVITE &&
        age <= COACH_QUESTION_UNTIL &&
        !wasSent('COACH_QUESTION')
      ) {
        return { kind: 'COACH_QUESTION', ref: '' };
      }
    }

    // A coach who does not train has no watch to connect
    const neverConnected =
      state.trains && state.providers.length === 0 && state.activityCount === 0;
    if (neverConnected) {
      if (
        age >= CONNECT_REMINDER_AFTER &&
        age <= CONNECT_REMINDER_UNTIL &&
        !wasSent('CONNECT_REMINDER')
      ) {
        return { kind: 'CONNECT_REMINDER', ref: '' };
      }
      if (
        age >= CONNECT_QUESTION_AFTER &&
        age <= CONNECT_QUESTION_UNTIL &&
        wasSent('CONNECT_REMINDER') &&
        !wasSent('CONNECT_QUESTION')
      ) {
        return { kind: 'CONNECT_QUESTION', ref: '' };
      }
    }

    // Once the history arrived: when the provider says it is all there, or
    // a day after connecting for those that send it as it comes
    const historyIn = active.some(
      (p) =>
        p.fullImportCompletedAt !== null || now - p.createdAt.getTime() >= DAY,
    );
    if (
      state.activityCount > 0 &&
      historyIn &&
      age <= IMPORT_DONE_UNTIL &&
      !wasSent('IMPORT_DONE')
    ) {
      return { kind: 'IMPORT_DONE', ref: '' };
    }

    const importDoneAt = sentAt('IMPORT_DONE');
    if (
      importDoneAt &&
      now - importDoneAt.getTime() >= PLAN_NUDGE_AFTER_IMPORT &&
      state.plannedCount === 0 &&
      !state.hasUpcomingRace &&
      !wasSent('PLAN_NUDGE')
    ) {
      return { kind: 'PLAN_NUDGE', ref: '' };
    }
  }

  // Not on the day of the Monday email either; the spacing then puts it
  // two days after it, still within the first week
  if (
    state.emailRecap &&
    !weeklyDay &&
    state.localDay <= RECAP_LAST_DAY &&
    state.previousMonthActivityCount >= RECAP_MIN_ACTIVITIES &&
    !wasSent('MONTHLY_RECAP', state.previousMonth)
  ) {
    return { kind: 'MONTHLY_RECAP', ref: state.previousMonth };
  }

  const firstConnection = Math.min(
    ...state.providers.map((p) => p.createdAt.getTime()),
  );
  if (
    state.newsConsent &&
    state.billingEnabled &&
    !state.isSupporter &&
    state.providers.length > 0 &&
    now - firstConnection >= SUPPORTER_ASK_AFTER &&
    state.activityCount >= SUPPORTER_ASK_MIN_ACTIVITIES &&
    !wasSent('SUPPORTER_ASK') &&
    // The letter just asked
    !state.sent.some(
      (email) =>
        email.kind === 'SUPPORT_LETTER' &&
        now - email.sentAt.getTime() < SUPPORTER_ASK_AFTER_LETTER,
    )
  ) {
    return { kind: 'SUPPORTER_ASK', ref: '' };
  }

  return null;
}
