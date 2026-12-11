// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ActivityStream, SPORT_TYPE } from '@openathlete/shared';

import { ActivityComparisonChart } from './activity-comparison-chart';

vi.mock('@/api/user', async () => {
  const { useQuery } = await import('@tanstack/react-query');
  return {
    useGetMeQuery: () =>
      useQuery({
        queryKey: ['UserAPI.getMe'],
        queryFn: () => ({}),
        staleTime: Infinity,
      }),
    useUpdateAccountMutation: () => ({ mutate: vi.fn() }),
  };
});
// Every message renders as its key, followed by its parameters
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy(
    {},
    {
      get: (_target, key) => (params?: Record<string, unknown>) =>
        params
          ? `${String(key)} ${Object.values(params).join(' ')}`
          : String(key),
    },
  ),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const range = <T,>(n: number, f: (i: number) => T): T[] =>
  Array.from({ length: n }, (_, i) => f(i));

// A: 1 km in 1000 s, a sample every 10 s, heart rate 100 to 200
const a: ActivityStream = {
  time: range(101, (i) => i * 10),
  distance: range(101, (i) => i * 10),
  heartrate: range(101, (i) => 100 + i),
  altitude: range(101, () => 50),
};
// B: 2 km in 1000 s, a sample every 4 s, heart rate 150, no altitude
const b: ActivityStream = {
  time: range(251, (i) => i * 4),
  distance: range(251, (i) => i * 8),
  heartrate: range(251, () => 150),
};

const queryClient = new QueryClient();
queryClient.setQueryData(['UserAPI.getMe'], {});

describe('ActivityComparisonChart', () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (streamA?: ActivityStream, streamB?: ActivityStream) => {
    act(() =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <ActivityComparisonChart
            a={streamA}
            b={streamB}
            sport={SPORT_TYPE.RUNNING}
          />
        </QueryClientProvider>,
      ),
    );
    const plot = container.querySelector<HTMLElement>('[data-chart-plot]');
    if (plot) {
      // jsdom lays nothing out: the plot spans 0 to 1000 px
      plot.getBoundingClientRect = () =>
        ({ left: 0, width: 1000, top: 0, height: 200 }) as DOMRect;
    }
  };

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const plot = () => container.querySelector<HTMLElement>('[data-chart-plot]')!;
  const pointer = (type: string, clientX: number, pointerType = 'mouse') =>
    act(() => {
      const event = new MouseEvent(type, { bubbles: true, clientX });
      Object.defineProperty(event, 'pointerType', { value: pointerType });
      plot().dispatchEvent(event);
    });
  const cursorValue = (track: string, side: 'a' | 'b') =>
    container
      .querySelector(
        `[data-compare-track="${track}"] [data-cursor-value="${side}"]`,
      )
      ?.textContent?.replace(/^[AB]/, '');
  const axisButton = (axis: string) =>
    container.querySelector<HTMLButtonElement>(`[data-compare-axis="${axis}"]`);

  it('overlays what either activity recorded and says what one lacks', () => {
    render(a, b);
    const tracks = [...container.querySelectorAll('[data-compare-track]')].map(
      (el) => el.getAttribute('data-compare-track'),
    );
    expect(tracks).toEqual(['speed', 'heartrate', 'altitude']);
    expect(
      container.querySelector(
        '[data-compare-track="altitude"] [data-track-missing="b"]',
      )?.textContent,
    ).toBe('activity_compare_track_missing B');
  });

  it('reads both activities at the same distance', () => {
    render(a, b);
    expect(axisButton('distance')!.getAttribute('aria-pressed')).toBe('true');
    // Halfway along 2 km: past the end of A, 1000 m into B
    pointer('pointermove', 500);
    expect(container.querySelector('[data-compare-cursor]')!.textContent).toBe(
      '1.00 kilometers',
    );
    expect(cursorValue('heartrate', 'a')).toBe('200 bpm');
    expect(cursorValue('heartrate', 'b')).toBe('150 bpm');
    // A quarter: 500 m, halfway through A
    pointer('pointermove', 250);
    expect(cursorValue('heartrate', 'a')).toBe('150 bpm');
    pointer('pointermove', 750);
    expect(cursorValue('heartrate', 'a')).toBe('–');
  });

  it('reads both activities at the same time', () => {
    render(a, b);
    act(() => axisButton('time')!.click());
    pointer('pointermove', 250);
    expect(container.querySelector('[data-compare-cursor]')!.textContent).toBe(
      '4:10',
    );
    // 250 s: sample 25 of A, sample 62.5 of B
    expect(cursorValue('heartrate', 'a')).toBe('125 bpm');
    expect(cursorValue('heartrate', 'b')).toBe('150 bpm');
  });

  it('keeps the cursor where a finger lifts, not where a mouse leaves', () => {
    render(a, b);
    pointer('pointerdown', 250, 'touch');
    pointer('pointerout', 250, 'touch');
    expect(cursorValue('heartrate', 'a')).toBe('150 bpm');
    pointer('pointerout', 250, 'mouse');
    expect(cursorValue('heartrate', 'a')).toBeUndefined();
  });

  it('moves the cursor with the arrow keys', () => {
    render(a, b);
    act(() => {
      plot().dispatchEvent(
        new KeyboardEvent('keydown', { key: 'End', bubbles: true }),
      );
    });
    expect(plot().getAttribute('aria-valuetext')).toBe('2.00 kilometers');
    act(() => {
      plot().dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
      );
    });
    expect(plot().getAttribute('aria-valuetext')).toBe('1.98 kilometers');
  });

  it('lines up on time when one activity has no distance', () => {
    const treadmill = { ...b, distance: range(251, () => 0) };
    render(a, treadmill);
    expect(axisButton('distance')).toBeNull();
    expect(container.querySelector('[data-chart-plot]')).not.toBeNull();
    expect(
      container.querySelector('[data-compare-chart-note]')!.textContent,
    ).toBe('activity_compare_no_distance B');
  });

  it('offers the moving time when an activity paused', () => {
    // A's timer paused from 300 s, resuming 100 s later than it would have
    const paused = {
      ...a,
      time: a.time!.map((t) => (t > 300 ? t + 100 : t)),
      timerPaused: range(101, (i) => +(i === 30)),
    };
    render(paused, b);
    act(() => axisButton('time')!.click());
    pointer('pointermove', 350);
    expect(cursorValue('heartrate', 'a')).toBe('activity_compare_paused');
    act(() => axisButton('moving')!.click());
    expect(axisButton('time')!.textContent).toBe('elapsed_time');
    // 350 s on the timer: the 110 s from 300 s to 410 s count for nothing
    pointer('pointermove', 350);
    expect(cursorValue('heartrate', 'a')).toBe('136 bpm');
  });

  it('says when an activity has nothing to chart', () => {
    render(a, undefined);
    expect(
      container.querySelector('[data-compare-chart-note]')!.textContent,
    ).toBe('activity_compare_no_streams B');
    render(undefined, undefined);
    expect(container.querySelector('[data-activity-compare-chart]')).toBeNull();
  });
});
