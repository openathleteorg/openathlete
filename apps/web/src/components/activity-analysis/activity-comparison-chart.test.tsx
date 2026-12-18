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

  const render = (
    streamA?: ActivityStream,
    streamB?: ActivityStream,
    failed?: { a?: boolean; b?: boolean },
  ) => {
    act(() =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <ActivityComparisonChart
            a={streamA}
            b={streamB}
            failed={failed}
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
  const pointer = (
    type: string,
    clientX: number,
    pointerType = 'mouse',
    clientY = 0,
  ) =>
    act(() => {
      const event = new MouseEvent(type, {
        bubbles: true,
        clientX,
        clientY,
        buttons: type === 'pointerup' ? 0 : 1,
      });
      Object.defineProperty(event, 'pointerType', { value: pointerType });
      Object.defineProperty(event, 'pointerId', { value: 1 });
      plot().dispatchEvent(event);
    });
  const key = (k: string, shiftKey = false) =>
    act(() => {
      plot().dispatchEvent(
        new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true }),
      );
    });
  const position = () => plot().getAttribute('aria-valuetext')?.split(';')[0];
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

  it('draws both lines to their own endpoint on the shared scale', () => {
    // Give Recharts a real width so that it produces SVG paths in jsdom.
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 0, 1000, 64));
    try {
      render(a, b);
      const lines = () =>
        Array.from(
          container.querySelectorAll(
            '[data-compare-track="heartrate"] .recharts-line-curve',
          ),
          (path) => path.getAttribute('d'),
        );
      // A covered half the distance of B, in the same amount of time.
      expect(lines()).toEqual(
        expect.arrayContaining([
          expect.stringMatching(/L500,[^L]+$/),
          expect.stringMatching(/L1000,[^L]+$/),
        ]),
      );
      act(() => axisButton('time')!.click());
      expect(lines()).toEqual([
        expect.stringMatching(/L1000,[^L]+$/),
        expect.stringMatching(/L1000,[^L]+$/),
      ]);
    } finally {
      rect.mockRestore();
    }
  });

  it('keeps the cursor where a finger lifts, not where a mouse leaves', () => {
    render(a, b);
    pointer('pointerdown', 250, 'touch');
    pointer('pointerup', 250, 'touch');
    pointer('pointerout', 250, 'touch');
    expect(cursorValue('heartrate', 'a')).toBe('150 bpm');
    pointer('pointerout', 250, 'mouse');
    expect(cursorValue('heartrate', 'a')).toBeUndefined();
  });

  it('scrubs with a finger moving sideways, not one scrolling the page', () => {
    render(a, b);
    // Up the page: the cursor stays put
    pointer('pointerdown', 250, 'touch', 100);
    pointer('pointermove', 252, 'touch', 60);
    pointer('pointermove', 254, 'touch', 20);
    pointer('pointerup', 254, 'touch', 20);
    expect(cursorValue('heartrate', 'a')).toBeUndefined();
    // Along the chart: it follows the finger
    pointer('pointerdown', 100, 'touch', 100);
    pointer('pointermove', 150, 'touch', 102);
    pointer('pointermove', 250, 'touch', 104);
    expect(cursorValue('heartrate', 'a')).toBe('150 bpm');
    pointer('pointerup', 250, 'touch', 104);
    expect(cursorValue('heartrate', 'a')).toBe('150 bpm');
  });

  it('moves the cursor with the keyboard, finely or by a stretch', () => {
    render(a, b);
    key('End');
    expect(position()).toBe('2.00 kilometers');
    key('ArrowLeft');
    expect(position()).toBe('2.00 kilometers');
    expect(plot().getAttribute('aria-valuenow')).toBe('1998');
    key('PageDown');
    expect(plot().getAttribute('aria-valuenow')).toBe('1898');
    key('ArrowLeft', true);
    expect(plot().getAttribute('aria-valuenow')).toBe('1798');
  });

  it('tells a screen reader both readings, not only the position', () => {
    render(a, b);
    pointer('pointermove', 250);
    expect(plot().getAttribute('aria-valuetext')).toContain(
      'heart_rate: A 150 bpm, B 150 bpm',
    );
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

  it('offers the moving time when both activities paused', () => {
    // A's timer paused from 300 s, resuming 100 s later than it would have
    const paused = {
      ...a,
      time: a.time!.map((t) => (t > 300 ? t + 100 : t)),
      timerPaused: range(101, (i) => +(i === 30)),
    };
    render(paused, b);
    expect(axisButton('moving')).toBeNull();
    // B paused too, at its very end
    render(paused, { ...b, timerPaused: range(251, (i) => +(i === 249)) });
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

  it('says when an activity could not be loaded, rather than has nothing', () => {
    render(a, undefined, { b: true });
    expect(
      container.querySelector('[data-compare-chart-note]')!.textContent,
    ).toBe('activity_compare_streams_failed B');
  });

  it('reports failed loads even if neither activity can be plotted', () => {
    render(undefined, undefined, { a: true, b: true });
    const note = () => container.querySelector('[data-compare-chart-note]');
    expect(note()?.textContent).toContain('activity_compare_streams_failed A');
    expect(note()?.textContent).toContain('activity_compare_streams_failed B');
    expect(plot()).toBeNull();

    render({}, undefined, { b: true });
    expect(note()?.textContent).toContain('activity_compare_no_streams A');
    expect(note()?.textContent).toContain('activity_compare_streams_failed B');
    expect(plot()).toBeNull();
  });
});
