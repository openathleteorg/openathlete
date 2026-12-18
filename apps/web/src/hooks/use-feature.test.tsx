// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Feature, FeatureAccessDto } from '@openathlete/shared';

import { FeatureState, useFeature } from './use-feature';

const mocks = vi.hoisted(() => ({
  channel: vi.fn<() => 'stripe' | 'app-store' | 'play-store' | null>(
    () => 'stripe',
  ),
  features: {} as Record<string, unknown>,
}));

vi.mock('@/api/subscription', () => ({
  useCurrentSubscription: () => ({
    data: { features: mocks.features },
    isLoading: false,
  }),
}));
vi.mock('@/utils/capacitor', () => ({ purchaseChannel: mocks.channel }));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const LOCKED: FeatureAccessDto = {
  available: false,
  reason: 'locked',
  availableToAllOn: null,
};

function stateOf(feature: Feature): FeatureState {
  let state: FeatureState | undefined;
  function Probe() {
    state = useFeature(feature);
    return null;
  }
  const root = createRoot(document.createElement('div'));
  act(() => root.render(<Probe />));
  act(() => root.unmount());
  return state as FeatureState;
}

beforeEach(() => {
  mocks.channel.mockReturnValue('stripe');
  mocks.features = {
    [Feature.LAB]: LOCKED,
    [Feature.COACH_COLUMNS]: LOCKED,
  };
});

describe('useFeature', () => {
  it('shows a lock on the web, where every plan is sold', () => {
    expect(stateOf(Feature.LAB)).toMatchObject({ locked: true, hidden: false });
    expect(stateOf(Feature.COACH_COLUMNS)).toMatchObject({
      locked: true,
      hidden: false,
    });
  });

  it.each(['app-store', 'play-store'] as const)(
    'in the %s app, locks what the store sells and hides the coach tools',
    (channel) => {
      mocks.channel.mockReturnValue(channel);
      // Supporter is sold there
      expect(stateOf(Feature.LAB)).toMatchObject({
        locked: true,
        hidden: false,
      });
      // The Coach plans are not, and nothing may point to them
      expect(stateOf(Feature.COACH_COLUMNS)).toMatchObject({
        locked: false,
        hidden: true,
      });
    },
  );

  it('keeps a coach tool in Supporter early access visible in a store app', () => {
    mocks.channel.mockReturnValue('app-store');
    mocks.features[Feature.COACH_COLUMNS] = {
      available: false,
      reason: 'early-access',
      availableToAllOn: '2027-02-01',
    };
    expect(stateOf(Feature.COACH_COLUMNS)).toMatchObject({
      locked: true,
      hidden: false,
    });
  });

  it('hides every lock in a build that sells nothing', () => {
    mocks.channel.mockReturnValue(null);
    expect(stateOf(Feature.LAB).hidden).toBe(true);
    expect(stateOf(Feature.COACH_COLUMNS).hidden).toBe(true);
  });
});
