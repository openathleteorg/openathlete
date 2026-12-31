// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ACTIVITY_LAYOUT_SECTIONS,
  ActivityLayoutSection,
} from '@openathlete/shared';

import { ActivityLayoutEditor } from './activity-layout-editor';

// Every message renders as its key
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy(
    {},
    {
      get: (_target, key) => (params?: { section?: string }) =>
        params?.section ? `${String(key)}:${params.section}` : String(key),
    },
  ),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const order = [...ACTIVITY_LAYOUT_SECTIONS];
const content = Object.fromEntries(
  order.map((section) => [
    section,
    section === 'map' ? null : <p>{section}</p>,
  ]),
) as Record<ActivityLayoutSection, React.ReactNode>;

describe('ActivityLayoutEditor', () => {
  let container: HTMLDivElement;
  let root: Root;
  const onChange = vi.fn();
  const onReset = vi.fn();
  const onDone = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.append(container);
    // One row of 100 px per section: jsdom lays nothing out
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: HTMLElement) {
        const section = this.dataset.layoutSection as ActivityLayoutSection;
        return new DOMRect(0, order.indexOf(section) * 100, 500, 90);
      },
    );
    root = createRoot(container);
    act(() =>
      root.render(
        <ActivityLayoutEditor
          order={order}
          content={content}
          onChange={onChange}
          onReset={onReset}
          onDone={onDone}
        />,
      ),
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  const row = (section: ActivityLayoutSection) =>
    container.querySelector<HTMLElement>(`[data-layout-section="${section}"]`)!;

  it('lists every section, those the activity lacks too', () => {
    expect(
      [...container.querySelectorAll<HTMLElement>('[data-layout-section]')].map(
        (item) => item.dataset.layoutSection,
      ),
    ).toEqual(order);
    expect(row('map').textContent).toContain('activity_layout_absent');
  });

  it('keeps the previews out of reach', () => {
    expect(row('laps').querySelector('[inert]')?.textContent).toBe('laps');
  });

  it('moves a section with the keyboard', async () => {
    const press = async (code: string) => {
      await act(async () => {
        (document.activeElement ?? document.body).dispatchEvent(
          new KeyboardEvent('keydown', { code, bubbles: true }),
        );
        // dnd-kit listens for the next keys a tick later
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    };
    row('comments').querySelector('button')!.focus();
    await press('Space');
    await press('ArrowUp');
    await press('Space');
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0][0] as ActivityLayoutSection[];
    expect(next.slice(-2)).toEqual(['comments', 'recording']);
    expect(next).toHaveLength(order.length);
  });

  it('goes back to the default order, and closes', () => {
    const [reset, done] = [...container.querySelectorAll('button')];
    act(() => reset.click());
    act(() => done.click());
    expect(onReset).toHaveBeenCalledOnce();
    expect(onDone).toHaveBeenCalledOnce();
  });
});
