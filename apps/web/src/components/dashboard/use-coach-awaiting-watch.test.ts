import { describe, expect, it, vi } from 'vitest';

import { coachAwaitingWatch } from './use-coach-awaiting-watch';

// The hook's own imports reach the API client
vi.mock('@/api/athlete', () => ({}));
vi.mock('@/api/provider/provider.hooks', () => ({}));

const ana = { firstName: 'Ana', lastName: 'Lopez' };

describe('coachAwaitingWatch', () => {
  it('names the coach of an athlete without a watch', () => {
    expect(coachAwaitingWatch([ana], [])).toBe('Ana Lopez');
  });

  it('says nothing once a watch is connected', () => {
    expect(coachAwaitingWatch([ana], [{ provider: 'GARMIN' }])).toBeNull();
  });

  it('says nothing to an athlete without a coach', () => {
    expect(coachAwaitingWatch([], [])).toBeNull();
  });

  it('waits for both lists before saying anything', () => {
    expect(coachAwaitingWatch(undefined, [])).toBeNull();
    expect(coachAwaitingWatch([ana], undefined)).toBeNull();
  });
});
