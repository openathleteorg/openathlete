// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MonotonyCard } from './monotony-card';
import { MonotonyWeek } from './monotony-data';

const response = vi.hoisted(() => ({ data: undefined as unknown }));
vi.mock('@/api/statistics', () => ({
  useStatisticsLoadQuery: () => ({ data: response.data }),
}));
// The charts need a laid out page: only what surrounds them is tested here
vi.mock('../ui/chart', () => ({
  ChartContainer: () => null,
  ChartTooltip: () => null,
  ChartTooltipContent: () => null,
}));
vi.mock('./metric-info', () => ({ MetricInfo: () => null }));
// Every message renders as its key, followed by its parameters
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy(
    {},
    {
      get: (_target, key) => (params?: Record<string, unknown>) =>
        [String(key), ...Object.values(params ?? {})].join(' '),
    },
  ),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const week = (start: string, data: Partial<MonotonyWeek> = {}) => ({
  start,
  loads: [0, 60, 60, 60, 60, 60, 80],
  load: 380,
  monotony: 2.53,
  strain: 963,
  compared: true,
  highMonotony: false,
  highStrain: false,
  ...data,
});

describe('MonotonyCard', () => {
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
  });

  const render = () =>
    act(() =>
      root.render(
        <MonotonyCard
          athleteId={1}
          period={{ start: new Date(), end: new Date() } as never}
          sport={null}
          group={null}
          enabled
        />,
      ),
    );
  const tiles = () =>
    [...container.querySelectorAll('[data-slot="metric-tile"]')].map(
      (tile) => tile.textContent,
    );

  it('leads with the latest week, and reads it against the athlete’s past', () => {
    response.data = {
      weeks: [
        week('2026-02-23'),
        week('2026-03-02', { highMonotony: true, highStrain: true }),
      ],
    };
    render();
    expect(tiles()).toEqual([
      'statistics_monotony2.53',
      'statistics_strain963',
      'weekly_load380',
    ]);
    expect(
      container.querySelector('[data-monotony-reading]')?.textContent,
    ).toBe('statistics_monotony_reading_high_both');
    // Two weeks: their evolution is drawn
    expect(
      container.querySelectorAll('[data-monotony-evolution]'),
    ).toHaveLength(2);
  });

  it('shows no figure rather than infinity on an even week', () => {
    response.data = {
      weeks: [
        week('2026-03-02', {
          loads: Array(7).fill(60),
          load: 420,
          monotony: null,
          strain: null,
        }),
      ],
    };
    render();
    expect(tiles()).toEqual([
      'statistics_monotony–',
      'statistics_strain–',
      'weekly_load420',
    ]);
    expect(container.textContent).toContain('statistics_monotony_reading_even');
    expect(container.textContent).not.toContain('Infinity');
    expect(container.querySelector('[data-monotony-evolution]')).toBeNull();
  });

  it('stays hidden without a completed week, or on an older API', () => {
    response.data = { weeks: [] };
    render();
    expect(container.querySelector('[data-monotony-card]')).toBeNull();
    response.data = { points: [] };
    render();
    expect(container.querySelector('[data-monotony-card]')).toBeNull();
  });
});
