import { describe, expect, it, vi } from 'vitest';

import { hasHeartRateProfile } from './training-form';

vi.mock('@/paraglide/messages', () => ({ m: {} }));

describe('hasHeartRateProfile', () => {
  it('needs both a max and a resting heart rate', () => {
    expect(hasHeartRateProfile([{ type: 'HR_MAX' }, { type: 'HR_REST' }])).toBe(
      true,
    );
    // What Garmin alone gives: a resting HR every night, never a max
    expect(
      hasHeartRateProfile([{ type: 'HR_REST' }, { type: 'HR_MAX_DAILY' }]),
    ).toBe(false);
    expect(hasHeartRateProfile([])).toBe(false);
  });
});
