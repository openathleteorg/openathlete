import { describe, expect, it, vi } from 'vitest';

import { blockedInvitations } from './club-capacity';

vi.mock('@/paraglide/messages', () => ({ m: {} }));
vi.mock('sonner', () => ({ toast: {} }));

const capacity = (athletes: number, staff: number) => ({
  plan: 'free' as const,
  athletes,
  maxAthletes: 30,
  staff,
  maxStaff: 3,
});
const invitations = [
  { role: 'ATHLETE' as const },
  { role: 'ATHLETE' as const },
  { role: 'COACH' as const },
];

describe('blockedInvitations', () => {
  it('counts the invitations of a kind the club has no room for', () => {
    expect(blockedInvitations(capacity(30, 2), invitations)).toBe(2);
    expect(blockedInvitations(capacity(12, 3), invitations)).toBe(1);
    expect(blockedInvitations(capacity(30, 3), invitations)).toBe(3);
  });

  it('counts none in a club with room, or where nothing is limited', () => {
    expect(blockedInvitations(capacity(12, 1), invitations)).toBe(0);
    expect(blockedInvitations(null, invitations)).toBe(0);
  });
});
