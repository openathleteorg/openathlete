// @vitest-environment jsdom
import { CoachRouteAPI } from '@/api/coach-route';
import { RoutingServiceAPI } from '@/api/routing-service';
import { TrainingRouteAPI } from '@/api/training-route';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type Feature,
  SPORT_TYPE,
  type TrainingRouteDto,
} from '@openathlete/shared';

import { TrainingRouteCard } from './training-route-card';

vi.mock('@/hooks/use-units', async () => {
  const { unitsFor } = await import('@/utils/units');
  return { useUnits: () => unitsFor('METRIC') };
});
vi.mock('@/api/event', () => ({
  useGetEventStreamQuery: () => ({
    data: { latlng: [[51, 13]] },
    isPending: false,
  }),
}));
const access = vi.hoisted(() => ({ current: 'free' }));
vi.mock('@/hooks/use-feature', () => ({
  useFeature: () => ({
    available: access.current === 'free',
    locked: access.current === 'locked',
    hidden: access.current === 'hidden',
  }),
}));
vi.mock('../supporter-perks/locks', async () => {
  const { useFeature } = await import('@/hooks/use-feature');
  return {
    EarlyAccessChip: () => null,
    FeatureGate: ({
      feature,
      children,
    }: {
      feature: Feature;
      children: ReactNode;
    }) => (useFeature(feature).available ? children : <div data-locked />),
  };
});
const downloadFile = vi.hoisted(() => vi.fn());
vi.mock('@/utils/csv', () => ({ downloadFile }));
vi.mock('../route-planner/plan-route-button', () => ({
  PlanRouteButton: () => null,
  EditRouteButton: () => <button data-edit-route />,
}));
vi.mock('../map/map', () => ({ Map: () => <div data-map /> }));
// Every message renders as its key.
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy({}, { get: (_target, key) => () => String(key) }),
}));
vi.mock('@/paraglide/runtime', () => ({ getLocale: () => 'en' }));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia ??= (() => ({
  matches: false,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
})) as unknown as typeof window.matchMedia;

const route: TrainingRouteDto = {
  name: 'Elbe loop',
  distance: 8200,
  elevationGain: 45,
  descent: 40,
  grade: 6,
  surfaces: null,
  points: [
    [51, 13, 110],
    [51.1, 13.1, null],
  ],
  source: 'Garmin fenix 8',
  recordedAt: new Date('2026-10-01T08:00:00Z'),
  editable: true,
};

const props = {
  athleteId: 1,
  session: { name: 'Easy run', sport: SPORT_TYPE.RUNNING, steps: [] },
};

describe('the route of a session', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    vi.spyOn(RoutingServiceAPI, 'status').mockResolvedValue({
      state: 'disconnected',
      keyHint: null,
      quotas: [],
      checkedAt: null,
    });
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    downloadFile.mockReset();
    access.current = 'free';
  });

  const settle = (ms = 0) =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, ms));
    });
  /** Waits for what takes several requests in a row, however slow they are */
  const eventually = async (check: () => void) => {
    for (let tries = 0; tries < 200; tries++) {
      try {
        return check();
      } catch {
        await settle(10);
      }
    }
    check();
  };
  const render = async () => {
    act(() =>
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <TrainingRouteCard {...props} eventId={7} />
          </MemoryRouter>
        </QueryClientProvider>,
      ),
    );
    await settle(20);
    await eventually(() =>
      expect(container.querySelector('[data-slot="skeleton"]')).toBeNull(),
    );
  };
  const click = async (selector: string) => {
    await eventually(() =>
      expect(document.querySelector(selector)).not.toBeNull(),
    );
    await act(async () =>
      document.querySelector<HTMLButtonElement>(selector)!.click(),
    );
    await settle(20);
  };

  it('takes the route of a filtered earlier run', async () => {
    vi.spyOn(TrainingRouteAPI, 'getRoute').mockResolvedValue(null);
    const candidates = vi
      .spyOn(TrainingRouteAPI, 'getCandidates')
      .mockResolvedValue({
        runs: [
          {
            eventId: 11,
            name: 'Elbe loop',
            startDate: route.recordedAt!,
            sport: SPORT_TYPE.RUNNING,
            distance: 8200,
            elevationGain: 45,
            averageSpeed: 3,
            source: 'Garmin fenix 8',
          },
        ],
        nextCursor: null,
      });
    const set = vi.spyOn(TrainingRouteAPI, 'setRoute').mockResolvedValue(route);

    await render();
    await click('[data-choose-route]');
    const max =
      document.querySelectorAll<HTMLInputElement>('fieldset input')[1];
    await act(async () => {
      // React only hears of a value set through the native setter
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!.call(max, '8,5');
      max.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle(260);
    expect(candidates).toHaveBeenLastCalledWith(
      { eventId: 7 },
      expect.objectContaining({ maxDistance: 8500, minDistance: undefined }),
      undefined,
    );

    await click('[data-route-candidate="11"]');
    await click('[data-use-route]');
    expect(set.mock.calls[0][0]).toEqual({
      eventId: 7,
      body: { activityEventId: 11 },
    });
    expect(container.querySelector('[data-map]')).not.toBeNull();
    expect(container.textContent).toContain('8.20 km');
    expect(container.textContent).toContain('45 m');
    expect(container.textContent).toContain('Garmin fenix 8');
  });

  it('plans one of the kept routes, without a day or altitude', async () => {
    const kept = {
      coachRouteId: 3,
      name: 'Heath loop',
      distance: 12_000,
      elevationGain: null,
      source: null,
      createdAt: new Date('2026-12-01'),
    };
    vi.spyOn(TrainingRouteAPI, 'getRoute').mockResolvedValue(null);
    vi.spyOn(TrainingRouteAPI, 'getCandidates').mockResolvedValue({
      runs: [],
      nextCursor: null,
    });
    vi.spyOn(CoachRouteAPI, 'list').mockResolvedValue([kept]);
    vi.spyOn(CoachRouteAPI, 'get').mockResolvedValue({
      ...kept,
      points: route.points,
    });
    const set = vi.spyOn(TrainingRouteAPI, 'setRoute').mockResolvedValue({
      ...route,
      name: 'Heath loop',
      distance: 12_000,
      elevationGain: null,
      source: null,
      recordedAt: null,
    });

    await render();
    await click('[data-choose-route]');
    await act(async () => {
      // Radix selects a tab on mouse down
      document
        .querySelectorAll('[role="tab"]')[1]
        .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    await settle(20);
    await click('[data-coach-route="3"] button');
    await click('[data-use-route]');
    expect(set.mock.calls[0][0]).toEqual({
      eventId: 7,
      body: { coachRouteId: 3 },
    });
    expect(container.textContent).toContain('12.00 km');
    expect(container.textContent).toContain('Heath loop');
    expect(container.textContent).not.toContain('training_route_from');
  });

  it('looks up what it runs on only with a key, and once', async () => {
    const lookUp = vi
      .spyOn(TrainingRouteAPI, 'getSurfaces')
      .mockResolvedValue([{ group: 'nature', share: 100 }]);
    const get = vi.spyOn(TrainingRouteAPI, 'getRoute').mockResolvedValue(route);
    const showsGround = (text: string) =>
      eventually(() =>
        expect(
          container.querySelector('[data-route-surfaces]')?.textContent,
        ).toContain(text),
      );
    const again = async () => {
      act(() => root.unmount());
      root = createRoot(container);
      await render();
    };
    await render();
    await showsGround('route_plan_ground_none');
    expect(lookUp).not.toHaveBeenCalled();

    vi.spyOn(RoutingServiceAPI, 'status').mockResolvedValue({
      state: 'connected',
      keyHint: null,
      quotas: [],
      checkedAt: null,
    });
    await again();
    await showsGround('route_plan_surface_nature');
    expect(container.textContent).toContain('openrouteservice.org');

    lookUp.mockRejectedValue(new Error());
    await again();
    await showsGround('route_plan_ground_none');
    expect(lookUp).toHaveBeenCalledTimes(2);

    get.mockResolvedValue({
      ...route,
      surfaces: [{ group: 'paved', share: 100 }],
    });
    await again();
    await showsGround('route_plan_surface_paved');
    expect(lookUp).toHaveBeenCalledTimes(2);
  });

  it('downloads the route as GPX', async () => {
    vi.spyOn(TrainingRouteAPI, 'getRoute').mockResolvedValue(route);
    const gpx = new Blob(['<gpx/>'], { type: 'application/gpx+xml' });
    const get = vi
      .spyOn(TrainingRouteAPI, 'getRouteGpx')
      .mockResolvedValue(gpx);
    await render();
    await click('[data-route-gpx]');
    expect(get).toHaveBeenCalledWith(7);
    expect(downloadFile).toHaveBeenCalledWith('2026-10-01-Elbe-loop.gpx', gpx);
  });

  it('offers to change only a route the reader may keep', async () => {
    const get = vi.spyOn(TrainingRouteAPI, 'getRoute');
    get.mockResolvedValue({ ...route, editable: false });
    await render();
    expect(container.querySelector('[data-map]')).not.toBeNull();
    expect(container.querySelector('[data-edit-route]')).toBeNull();
    act(() => root.unmount());
    root = createRoot(container);
    get.mockResolvedValue(route);
    await render();
    expect(container.querySelector('[data-edit-route]')).not.toBeNull();
  });

  it('removes the route', async () => {
    vi.spyOn(TrainingRouteAPI, 'getRoute').mockResolvedValue(route);
    vi.spyOn(TrainingRouteAPI, 'removeRoute').mockResolvedValue();
    await render();
    const remove = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'remove',
    )!;
    await act(async () => remove.click());
    await settle(20);
    expect(container.querySelector('[data-choose-route]')).not.toBeNull();
  });

  it('locks choosing a route, never the one a session already has', async () => {
    access.current = 'locked';
    vi.spyOn(RoutingServiceAPI, 'status').mockResolvedValue({
      state: 'connected',
      keyHint: null,
      quotas: [],
      checkedAt: null,
    });
    const lookUp = vi.spyOn(TrainingRouteAPI, 'getSurfaces');
    vi.spyOn(TrainingRouteAPI, 'getRoute').mockResolvedValue(route);
    vi.spyOn(TrainingRouteAPI, 'removeRoute').mockResolvedValue();
    await render();
    expect(container.querySelector('[data-map]')).not.toBeNull();
    expect(container.querySelector('[data-route-gpx]')).not.toBeNull();
    expect(container.textContent).not.toContain('training_route_change');
    expect(container.textContent).toContain('8.20 km');
    expect(container.querySelector('[data-edit-route]')).toBeNull();
    expect(container.querySelector('[data-route-details]')).toBeNull();
    expect(lookUp).not.toHaveBeenCalled();
    const remove = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'remove',
    )!;
    await act(async () => remove.click());
    await settle(20);
    expect(container.querySelector('[data-locked]')).not.toBeNull();
    expect(container.querySelector('[data-choose-route]')).toBeNull();
  });

  it('shows nothing where a build cannot offer it, except a route already there', async () => {
    access.current = 'hidden';
    const get = vi.spyOn(TrainingRouteAPI, 'getRoute').mockResolvedValue(null);
    await render();
    expect(container.innerHTML).toBe('');
    act(() => root.unmount());
    root = createRoot(container);
    get.mockResolvedValue(route);
    await render();
    await eventually(() =>
      expect(container.querySelector('[data-map]')).not.toBeNull(),
    );
  });

  it('says so when the route cannot be read, rather than offering one', async () => {
    vi.spyOn(TrainingRouteAPI, 'getRoute').mockRejectedValue(new Error());
    act(() =>
      root.render(
        <QueryClientProvider
          client={
            new QueryClient({ defaultOptions: { queries: { retry: false } } })
          }
        >
          <TrainingRouteCard {...props} eventId={7} />
        </QueryClientProvider>,
      ),
    );
    await eventually(() =>
      expect(container.textContent).toContain('training_route_load_failed'),
    );
    expect(container.querySelector('[data-choose-route]')).toBeNull();
  });
});
