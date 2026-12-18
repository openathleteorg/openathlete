// @vitest-environment jsdom
import {
  ACCESS_TOKEN,
  CURRENT_SPACE,
  TRACKING_CONSENT_KEY,
  clear,
} from '@/utils/local-storage';
import { afterEach, describe, expect, it } from 'vitest';

import { spaceFor } from './stored-space';

const coach = { userId: 7, roles: ['ATHLETE', 'COACH'] as const };
const athlete = { userId: 8, roles: ['ATHLETE'] as const };
const as = (user: {
  userId: number;
  roles: readonly string[];
  onboardingRoles?: readonly string[];
}) => user as Parameters<typeof spaceFor>[0];

afterEach(() => localStorage.clear());

describe('spaceFor', () => {
  it('opens the space the account chose last on this device', () => {
    localStorage.setItem(CURRENT_SPACE, '7:COACH');
    expect(spaceFor(as(coach))).toBe('COACH');
  });

  it('never gives another account the space of the previous one', () => {
    localStorage.setItem(CURRENT_SPACE, '7:COACH');
    expect(spaceFor(as({ ...coach, userId: 9 }))).toBe('ATHLETE');
    expect(spaceFor(as(athlete))).toBe('ATHLETE');
  });

  it('keeps a space written before it carried its account, for a coach only', () => {
    localStorage.setItem(CURRENT_SPACE, 'COACH');
    expect(spaceFor(as(coach))).toBe('COACH');
    expect(spaceFor(as(athlete))).toBe('ATHLETE');
  });

  it('opens on the athlete space by default', () => {
    expect(spaceFor(as(coach))).toBe('ATHLETE');
    expect(spaceFor(null)).toBe('ATHLETE');
  });

  it('opens an account that signed up as a coach only on its athletes', () => {
    const coachOnly = { ...coach, onboardingRoles: ['COACH'] };
    expect(spaceFor(as(coachOnly))).toBe('COACH');
    // Someone who also trains chose nothing yet: their own calendar
    expect(
      spaceFor(as({ ...coach, onboardingRoles: ['ATHLETE', 'COACH'] })),
    ).toBe('ATHLETE');
    // What another account left on this browser does not decide either
    localStorage.setItem(CURRENT_SPACE, '9:ATHLETE');
    expect(spaceFor(as(coachOnly))).toBe('COACH');
  });

  it('keeps the athlete space a coach chose', () => {
    localStorage.setItem(CURRENT_SPACE, '7:ATHLETE');
    expect(spaceFor(as({ ...coach, onboardingRoles: ['COACH'] }))).toBe(
      'ATHLETE',
    );
  });

  it('survives signing out, as the answer to the tracking banner does', () => {
    localStorage.setItem(CURRENT_SPACE, '7:COACH');
    localStorage.setItem(TRACKING_CONSENT_KEY, 'denied');
    localStorage.setItem(ACCESS_TOKEN, 'token');

    clear();

    expect(spaceFor(as(coach))).toBe('COACH');
    expect(localStorage.getItem(TRACKING_CONSENT_KEY)).toBe('denied');
    expect(localStorage.getItem(ACCESS_TOKEN)).toBeNull();
  });
});
