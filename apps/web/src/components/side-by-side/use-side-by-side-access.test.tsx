// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useSideBySideAccess } from './use-side-by-side-access';

const DEMO = { athleteId: 1, user: { demoOwnerId: 7 } };
const real = (athleteId: number) => ({
  athleteId,
  user: { demoOwnerId: null },
});

const mocks = vi.hoisted(() => ({
  feature: { locked: false, hidden: false },
  athletes: [] as unknown[],
}));
vi.mock('@/hooks/use-feature', () => ({ useFeature: () => mocks.feature }));
vi.mock('@/api/athlete', () => ({
  useGetMyCoachedAthletesQuery: () => ({ data: mocks.athletes }),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function read() {
  let access!: ReturnType<typeof useSideBySideAccess>;
  function Probe() {
    access = useSideBySideAccess();
    return null;
  }
  const root = createRoot(document.createElement('div'));
  act(() => root.render(<Probe />));
  act(() => root.unmount());
  return access;
}

describe('useSideBySideAccess', () => {
  beforeEach(() => {
    mocks.feature = { locked: false, hidden: false };
    mocks.athletes = [real(2), DEMO, real(3)];
  });

  it('opens every pair without billing or with a Coach plan', () => {
    const access = read();
    expect(access).toMatchObject({ hidden: false, locked: false });
    expect(access.firstId).toBeUndefined();
    expect(access.isLocked(2, 3)).toBe(false);
  });

  it('opens only the pairs with the demo athlete when locked', () => {
    mocks.feature.locked = true;
    const access = read();
    expect(access).toMatchObject({ locked: false, firstId: 1 });
    expect(access.isLocked(2, 1)).toBe(false);
    expect(access.isLocked(2, 3)).toBe(true);
  });

  it('opens nothing when locked without a demo athlete', () => {
    mocks.feature.locked = true;
    mocks.athletes = [real(2), real(3)];
    const access = read();
    expect(access.locked).toBe(true);
    expect(access.isLocked(2, 3)).toBe(true);
    // A missing side is not a missing demo athlete
    expect(access.isLocked(2, undefined)).toBe(true);
  });

  it('stays out of sight with a single athlete, or where nothing is sold', () => {
    mocks.athletes = [real(2)];
    expect(read().hidden).toBe(true);
    mocks.athletes = [real(2), real(3)];
    mocks.feature.hidden = true;
    expect(read().hidden).toBe(true);
  });
});
