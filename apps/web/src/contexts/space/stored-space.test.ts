// @vitest-environment jsdom
import { CURRENT_SPACE } from '@/utils/local-storage';
import { afterEach, describe, expect, it } from 'vitest';

import { spaceFor } from './stored-space';

const coach = { userId: 7, roles: ['ATHLETE', 'COACH'] as const };
const athlete = { userId: 8, roles: ['ATHLETE'] as const };
const as = (user: { userId: number; roles: readonly string[] }) =>
  user as Parameters<typeof spaceFor>[0];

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
});
