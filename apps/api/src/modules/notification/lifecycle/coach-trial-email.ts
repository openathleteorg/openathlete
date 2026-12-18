const DAY = 24 * 60 * 60 * 1000;

/** How long after it started a trial is still announced by email */
export const COACH_TRIAL_STARTED_WITHIN = 3 * DAY;

/** How long before its end a trial's end is announced */
export const COACH_TRIAL_ENDING_NOTICE = 5 * DAY;

export interface CoachTrialEmailState {
  now: Date;
  /** When the trial started, and when it ends */
  usedAt: Date;
  endsAt: Date;
  /** The coach pays for coaching rights now: the trial's end changes nothing */
  hasCoachRights: boolean;
  sent: ('COACH_TRIAL_STARTED' | 'COACH_TRIAL_ENDING')[];
}

/**
 * The email a Coach trial calls for now, if any: a word when it starts,
 * which the coach may not have seen happen (an athlete accepted an
 * invitation), and one five days before it ends. Neither is sent late, and
 * neither to someone who subscribed in the meantime.
 */
export function coachTrialEmail(
  state: CoachTrialEmailState,
): 'COACH_TRIAL_STARTED' | 'COACH_TRIAL_ENDING' | null {
  const now = state.now.getTime();
  const left = state.endsAt.getTime() - now;
  if (left <= 0 || state.hasCoachRights) return null;
  if (left <= COACH_TRIAL_ENDING_NOTICE) {
    return state.sent.includes('COACH_TRIAL_ENDING')
      ? null
      : 'COACH_TRIAL_ENDING';
  }
  if (
    now - state.usedAt.getTime() <= COACH_TRIAL_STARTED_WITHIN &&
    !state.sent.includes('COACH_TRIAL_STARTED')
  ) {
    return 'COACH_TRIAL_STARTED';
  }
  return null;
}
