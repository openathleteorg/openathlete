// @vitest-environment jsdom
import { CoachRouteAPI } from '@/api/coach-route';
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
vi.mock('../map/map', () => ({
  Map: ({ pins }: { pins?: number[][] }) => (
    <div data-map data-pins={JSON.stringify(pins)} />
  ),
}));
// Every message renders as its key.
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy(
    {},
    {
      get:
        (_target, key) =>
        ({ grade }: { grade?: string } = {}) =>
          grade ? `${String(key)} ${grade}` : String(key),
    },
  ),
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
  points: [
    [51, 13, 110],
    [51.1, 13.1, null],
  ],
  source: 'Garmin fenix 8',
  recordedAt: new Date('2026-10-01T08:00:00Z'),
};

describe('the route of a session', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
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
  const render = async () => {
    act(() =>
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <TrainingRouteCard eventId={7} sport={SPORT_TYPE.TRAIL_RUNNING} />
          </MemoryRouter>
        </QueryClientProvider>,
      ),
    );
    await settle(20);
  };
  const click = async (selector: string) => {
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
      expect.objectContaining({
        group: 'RUNNING',
        maxDistance: 8500,
        minDistance: undefined,
      }),
      undefined,
    );

    await click('[data-route-candidate="11"]');
    await click('[data-use-route]');
    expect(set.mock.calls[0][0]).toEqual({
      eventId: 7,
      body: { activityEventId: 11 },
    });
    expect(container.querySelector('[data-map]')).not.toBeNull();
    expect(container.textContent).toContain('8.20 km · 45');
    expect(container.textContent).toContain('Garmin fenix 8');
  });

  it('plans one of the kept routes, without a day or altitude', async () => {
    const kept = {
      coachRouteId: 3,
      name: 'Heath loop',
      sport: null,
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
    expect(container.textContent).toContain('12.00 kmHeath loop');
    expect(container.textContent).not.toContain('training_route_from');
  });

  it('shows where a point of the elevation profile is on the map', async () => {
    vi.spyOn(TrainingRouteAPI, 'getRoute').mockResolvedValue({
      ...route,
      points: [
        [51, 13, 110],
        [51.01, 13, 155],
        [51.04, 13, 120],
      ],
    });
    // Everyone who sees the route sees how it climbs
    access.current = 'locked';
    await render();
    const profile = container.querySelector('[data-route-profile]')!;
    expect(profile.textContent).toContain('110 meters – 155 meters');
    expect(
      [...profile.querySelectorAll('dd')].map((value) => value.textContent),
    ).toEqual(['45 meters', '35 meters', 'world_route_max_grade 2.2']);
    const chart = profile.querySelector('svg[role="img"]')!;
    chart.getBoundingClientRect = () => ({ left: 0, width: 400 }) as DOMRect;
    const pins = () =>
      container.querySelector('[data-map]')!.getAttribute('data-pins');
    const pointer = (type: string, clientX = 0, pointerType = 'mouse') =>
      act(async () => {
        const event = new MouseEvent(type, { bubbles: true, clientX });
        chart.dispatchEvent(Object.assign(event, { pointerType }));
      });
    await pointer('pointermove', 110);
    expect(pins()).toBe('[[51.01,13]]');
    expect(profile.textContent).toContain('2.05 km · 155 meters · -0.6');
    // The same point, from the side the route climbs to it
    await pointer('pointermove', 90);
    expect(profile.textContent).toContain('2.05 km · 155 meters · +2.2');
    // React takes leaving from the pointer going out; a lifted finger keeps
    // the point it chose
    await pointer('pointerout', 0, 'touch');
    expect(pins()).not.toBeNull();
    await pointer('pointerout');
    expect(pins()).toBeNull();
  });

  it('says so when the route has no altitude', async () => {
    vi.spyOn(TrainingRouteAPI, 'getRoute').mockResolvedValue({
      ...route,
      elevationGain: null,
      points: [
        [51, 13, null],
        [51.1, 13.1, null],
      ],
    });
    await render();
    expect(container.querySelector('[data-route-profile]')).toBeNull();
    expect(container.textContent).toContain('training_route_no_altitude');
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
    vi.spyOn(TrainingRouteAPI, 'getRoute').mockResolvedValue(route);
    vi.spyOn(TrainingRouteAPI, 'removeRoute').mockResolvedValue();
    await render();
    expect(container.querySelector('[data-map]')).not.toBeNull();
    expect(container.querySelector('[data-route-gpx]')).not.toBeNull();
    expect(container.textContent).not.toContain('training_route_change');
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
    expect(container.querySelector('[data-map]')).not.toBeNull();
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
          <TrainingRouteCard eventId={7} sport={SPORT_TYPE.TRAIL_RUNNING} />
        </QueryClientProvider>,
      ),
    );
    await settle(20);
    expect(container.textContent).toContain('training_route_load_failed');
    expect(container.querySelector('[data-choose-route]')).toBeNull();
  });
});
