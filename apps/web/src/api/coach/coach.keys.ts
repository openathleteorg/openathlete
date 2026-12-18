export const coachKeys = {
  all: ['coach'] as const,
  dashboard: (start?: string, end?: string, compare = false) =>
    [
      ...coachKeys.all,
      'dashboard',
      start || 'auto',
      end || 'auto',
      compare,
    ] as const,
  thresholds: ['coach', 'thresholds'] as const,
  gettingStarted: ['coach', 'getting-started'] as const,
  staffReport: (week: string | null) =>
    [...coachKeys.all, 'staff-report', week] as const,
  monitoring: (athleteId: number, from: string, to: string) =>
    [...coachKeys.all, 'monitoring', athleteId, from, to] as const,
  getPendingInvitations: ['coach', 'invitations', 'pending'] as const,
};
