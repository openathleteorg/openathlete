// @vitest-environment jsdom
import { CoachRoutesView } from '@/views/dashboard/coach-routes-view';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SPORT_TYPE } from '@openathlete/shared';

import { RouteField } from '../create-event-dialog/components/route-field';

const access = vi.hoisted(() => ({ current: 'free' }));
vi.mock('@/hooks/use-feature', () => ({
  useFeature: () => ({
    available: access.current === 'free',
    hidden: access.current === 'hidden',
  }),
}));
vi.mock('@/components/supporter-perks/locks', () => ({
  EarlyAccessChip: () => null,
  FeatureGate: ({ children }: { children: ReactNode }) =>
    access.current === 'free' ? (
      children
    ) : access.current === 'locked' ? (
      <i data-locked />
    ) : null,
}));
vi.mock('../route-planner/plan-route-button', () => ({
  PlanRouteButton: () => <i data-plan-route />,
  EditRouteButton: () => <i data-edit-route />,
}));
vi.mock('./coach-route-list', () => ({
  CoachRouteList: () => <i data-kept-routes />,
}));

const kept = {
  coachRouteId: 3,
  name: 'Elbe loop',
  distance: 10000,
  elevationGain: null,
  source: null,
};

describe('locks on planning with routes', () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    window.matchMedia ??= (() => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    access.current = 'free';
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  const show = (state: string, children: ReactNode) => {
    access.current = state;
    act(() =>
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>{children}</MemoryRouter>
        </QueryClientProvider>,
      ),
    );
  };
  const buttons = () =>
    [...container.querySelectorAll('button')].map((b) => b.textContent);
  const planner = () => container.querySelector('a[href$="/routes/plan"]');
  const field = (choice: typeof kept | null) => (
    <RouteField
      session={{ name: 'Easy run', sport: SPORT_TYPE.RUNNING, steps: [] }}
      choice={choice as never}
      onChange={() => undefined}
    />
  );

  it('offers a route in the form only to those who may choose one', () => {
    show('free', field(null));
    expect(container.querySelector('[data-choose-route]')).not.toBeNull();
    expect(container.querySelector('[data-plan-route]')).not.toBeNull();
    show('locked', field(null));
    expect(container.querySelector('[data-choose-route]')).toBeNull();
    expect(container.querySelector('[data-plan-route]')).toBeNull();
    expect(container.querySelector('[data-locked]')).not.toBeNull();
    show('hidden', field(null));
    expect(container.innerHTML).toBe('');
  });

  it('keeps a route already in the form visible and removable', () => {
    show('free', field(kept));
    expect(buttons()).toHaveLength(2);
    expect(container.querySelector('[data-edit-route]')).not.toBeNull();
    for (const state of ['locked', 'hidden']) {
      show(state, field(kept));
      expect(container.textContent).toContain('Elbe loop');
      expect(buttons()).toEqual(['Remove']);
      expect(container.querySelector('i')).toBeNull();
    }
  });

  it('locks adding to My routes, never the routes kept', () => {
    show('free', <CoachRoutesView />);
    expect(buttons()).toContain('From my runs');
    expect(planner()).not.toBeNull();
    for (const state of ['locked', 'hidden']) {
      show(state, <CoachRoutesView />);
      expect(buttons()).not.toContain('From my runs');
      expect(planner()).toBeNull();
      expect(container.querySelector('[data-kept-routes]')).not.toBeNull();
    }
  });
});
