// @vitest-environment jsdom
import { ReactElement, act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HeatmapSection } from './heatmap-section';
import { TileExplorerSection } from './tile-explorer-section';

const state = vi.hoisted(() => ({
  available: true,
  tiles: undefined as unknown,
  heatmap: undefined as unknown,
}));
vi.mock('@/api/statistics', () => ({
  useStatisticsTilesQuery: () => ({ data: state.tiles }),
  useStatisticsHeatmapQuery: () => ({ data: state.heatmap }),
}));
vi.mock('@/hooks/use-feature', () => ({
  useFeature: () => ({ available: state.available }),
}));
vi.mock('@/components/supporter-perks/locks', () => ({
  EarlyAccessChip: () => null,
}));
vi.mock('./stat-section', () => ({
  StatSection: ({
    id,
    children,
  }: {
    id: string;
    children: (visible: boolean) => ReactElement;
  }) => <section id={id}>{children(true)}</section>,
}));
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

const NO_TILES = {
  tiles: [],
  newTiles: [],
  square: null,
  cluster: [],
  years: [],
};
const props = {
  athleteId: 1,
  period: { start: new Date(), end: new Date() } as never,
  sport: null,
  group: null,
};

describe('the maps of the statistics', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    state.available = true;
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
        <>
          <TileExplorerSection {...props} />
          <HeatmapSection {...props} />
        </>,
      ),
    );

  it('say they are being prepared while the history is read', () => {
    state.tiles = { ...NO_TILES, pending: 340, preparing: true };
    state.heatmap = { activities: [], total: 0, pending: 120, preparing: true };
    render();
    expect(
      [...container.querySelectorAll('[data-map-preparing]')].map(
        (element) => element.textContent,
      ),
    ).toEqual([
      'maps_preparing_titlemaps_preparing_body 340',
      'maps_preparing_titlemaps_preparing_body 120',
    ]);
  });

  it('say there is nothing once all is read', () => {
    state.tiles = { ...NO_TILES, pending: 0, preparing: false };
    state.heatmap = { activities: [], total: 0, pending: 0, preparing: false };
    render();
    expect(container.textContent).toBe('tile_explorer_emptyheatmap_empty');
  });

  it('are both absent without their feature', () => {
    state.available = false;
    render();
    expect(container.innerHTML).toBe('');
  });
});
