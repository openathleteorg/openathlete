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
      get: (_target, key) => (params?: Record<string, string | number>) =>
        [String(key), ...Object.values(params ?? {})].join(':'),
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

  const press = async (code: string) => {
    await act(async () => {
      (document.activeElement ?? document.body).dispatchEvent(
        new KeyboardEvent('keydown', {
          code,
          key: code,
          bubbles: true,
          cancelable: true,
        }),
      );
      // dnd-kit listens for the next keys a tick later
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  };
  const announced = () =>
    container.querySelector('[aria-live="assertive"]')?.textContent;
  const total = order.length;

  it('moves a section with the keyboard', async () => {
    row('comments').querySelector('button')!.focus();
    await press('Space');
    await press('ArrowUp');
    await press('Space');
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0][0] as ActivityLayoutSection[];
    expect(next.slice(-2)).toEqual(['comments', 'recording']);
    expect(next).toHaveLength(order.length);
  });

  it('says each step of a move to screen readers', async () => {
    const handle = row('comments').querySelector('button')!;
    expect(
      document.getElementById(handle.getAttribute('aria-describedby')!)
        ?.textContent,
    ).toBe('activity_layout_instructions');
    expect(handle.hasAttribute('aria-roledescription')).toBe(false);

    handle.focus();
    await press('Space');
    expect(announced()).toBe(
      `activity_layout_picked_up:event_comments_title:${total}:${total}`,
    );
    await press('ArrowUp');
    expect(announced()).toBe(
      `activity_layout_moved:event_comments_title:${total - 1}:${total}`,
    );
    await press('Space');
    expect(announced()).toBe(
      `activity_layout_dropped:event_comments_title:${total - 1}:${total}`,
    );
  });

  it('gives up a move with Escape, without closing the dialog around', async () => {
    // A dialog listens as Radix does, on the document before dnd-kit, and
    // closes unless the event is prevented by then
    const closes = vi.fn();
    const dialog = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) closes();
    };
    document.addEventListener('keydown', dialog, true);
    row('comments').querySelector('button')!.focus();
    await press('Space');
    await press('ArrowUp');
    await press('Escape');
    expect(announced()).toBe(
      `activity_layout_cancelled:event_comments_title:${total}:${total}`,
    );
    expect(onChange).not.toHaveBeenCalled();
    expect(closes).not.toHaveBeenCalled();
    await press('Escape');
    expect(closes).toHaveBeenCalledOnce();
    document.removeEventListener('keydown', dialog, true);
  });

  it('takes the focus from the button that opened it', () => {
    expect(document.activeElement).toBe(
      container.querySelector('[data-activity-layout-editor]'),
    );
  });

  it('goes back to the default order, and closes', () => {
    const [reset, done] = [...container.querySelectorAll('button')];
    act(() => reset.click());
    expect(container.querySelector('span[role="status"]')?.textContent).toBe(
      'activity_layout_reset_done',
    );
    act(() => done.click());
    expect(onReset).toHaveBeenCalledOnce();
    expect(onDone).toHaveBeenCalledOnce();
  });
});
