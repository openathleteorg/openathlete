import { CoachTrialEmailState, coachTrialEmail } from './coach-trial-email';

const DAY = 24 * 60 * 60 * 1000;
const START = new Date('2027-01-10T09:00:00Z');

function state(
  daysIn: number,
  over: Partial<CoachTrialEmailState> = {},
): CoachTrialEmailState {
  return {
    now: new Date(START.getTime() + daysIn * DAY),
    usedAt: START,
    endsAt: new Date(START.getTime() + 30 * DAY),
    hasCoachRights: false,
    sent: [],
    ...over,
  };
}

describe('coachTrialEmail', () => {
  it('announces the trial in its first days, once', () => {
    expect(coachTrialEmail(state(0))).toBe('COACH_TRIAL_STARTED');
    expect(coachTrialEmail(state(2.5))).toBe('COACH_TRIAL_STARTED');
    expect(
      coachTrialEmail(state(0, { sent: ['COACH_TRIAL_STARTED'] })),
    ).toBeNull();
    // Too late to announce: email was off when it started
    expect(coachTrialEmail(state(4))).toBeNull();
  });

  it('announces the end five days ahead, once', () => {
    expect(coachTrialEmail(state(24.5))).toBeNull();
    expect(coachTrialEmail(state(25.5))).toBe('COACH_TRIAL_ENDING');
    expect(coachTrialEmail(state(29.9))).toBe('COACH_TRIAL_ENDING');
    expect(
      coachTrialEmail(
        state(27, { sent: ['COACH_TRIAL_STARTED', 'COACH_TRIAL_ENDING'] }),
      ),
    ).toBeNull();
  });

  it('says nothing once the trial is over', () => {
    expect(coachTrialEmail(state(30))).toBeNull();
    expect(coachTrialEmail(state(45))).toBeNull();
  });

  it('says nothing to someone who pays for a coach plan', () => {
    expect(coachTrialEmail(state(1, { hasCoachRights: true }))).toBeNull();
    expect(coachTrialEmail(state(27, { hasCoachRights: true }))).toBeNull();
  });
});
