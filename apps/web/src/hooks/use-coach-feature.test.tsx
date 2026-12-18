// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { Feature } from '@openathlete/shared';

import { useCoachFeatureFor } from './use-coach-feature';
import type { FeatureState } from './use-feature';

const mocks = vi.hoisted(() => ({ state: {} as FeatureState }));

vi.mock('@/api/athlete', () => ({
  useGetMyCoachedAthletesQuery: () => ({
    data: [
      { athleteId: 1, user: { demoOwnerId: 7 } },
      { athleteId: 2, user: { demoOwnerId: null } },
    ],
  }),
}));
vi.mock('./use-feature', () => ({ useFeature: () => mocks.state }));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function read(feature: Feature, athleteId: number | undefined) {
  let state!: FeatureState;
  function Probe() {
    state = useCoachFeatureFor(feature, athleteId);
    return null;
  }
  const root = createRoot(document.createElement('div'));
  act(() => root.render(<Probe />));
  act(() => root.unmount());
  return state;
}

const base: FeatureState = {
  available: false,
  locked: true,
  hidden: false,
  earlyAccess: false,
  reason: 'locked',
  availableToAllOn: null,
  isLoading: false,
};

describe('useCoachFeatureFor', () => {
  it('opens a locked coach tool on the demo athlete, and on no one else', () => {
    mocks.state = base;
    expect(read(Feature.COACH_MONITORING_VIEW, 1)).toMatchObject({
      available: true,
      locked: false,
    });
    expect(read(Feature.COACH_MONITORING_VIEW, 2)).toBe(base);
    expect(read(Feature.COACH_MONITORING_VIEW, undefined)).toBe(base);
  });

  it('opens nothing else there: a Supporter perk, or a tool this build hides', () => {
    mocks.state = base;
    expect(read(Feature.LAB, 1)).toBe(base);
    // The stores sell no Coach plan: the tool stays out of sight
    mocks.state = { ...base, locked: false, hidden: true };
    expect(read(Feature.COACH_MONITORING_VIEW, 1)).toBe(mocks.state);
  });
});
