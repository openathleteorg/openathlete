// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TemplateLibraryResizeHandle } from './template-library-resize-handle';
import {
  TEMPLATE_LIBRARY_DEFAULT_WIDTH,
  TEMPLATE_LIBRARY_MIN_WIDTH,
} from './utils/template-library-width';

// Every message renders as its key
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy({}, { get: (_target, key) => () => String(key) }),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('TemplateLibraryResizeHandle', () => {
  let container: HTMLDivElement;
  let root: Root;
  const onResize = vi.fn();
  const onResizeEnd = vi.fn();
  const onResizingChange = vi.fn();

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    // jsdom has no pointer capture
    HTMLElement.prototype.setPointerCapture = vi.fn();
    act(() =>
      root.render(
        <TemplateLibraryResizeHandle
          width={400}
          viewportWidth={1600}
          onResize={onResize}
          onResizeEnd={onResizeEnd}
          onResizingChange={onResizingChange}
        />,
      ),
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  const handle = () =>
    container.querySelector<HTMLElement>('[data-template-library-resize]')!;

  const pointer = (type: string, clientX: number) =>
    act(() => {
      handle().dispatchEvent(
        new MouseEvent(type, { bubbles: true, clientX, button: 0 }),
      );
    });

  it('is a named, focusable separator with its bounds', () => {
    expect(handle().getAttribute('role')).toBe('separator');
    expect(handle().getAttribute('aria-label')).toBe('template_library_resize');
    expect(handle().tabIndex).toBe(0);
    expect(handle().getAttribute('aria-valuenow')).toBe('400');
    expect(handle().getAttribute('aria-valuemin')).toBe(
      String(TEMPLATE_LIBRARY_MIN_WIDTH),
    );
    expect(handle().getAttribute('aria-valuemax')).toBe('640');
  });

  it('follows the pointer and keeps the width where it is let go', () => {
    pointer('pointerdown', 100);
    expect(onResizingChange).toHaveBeenLastCalledWith(true);
    pointer('pointermove', 150);
    expect(onResize).toHaveBeenLastCalledWith(450);
    pointer('pointerup', 180);
    expect(onResizeEnd).toHaveBeenCalledWith(480);
    expect(onResizingChange).toHaveBeenLastCalledWith(false);
  });

  it('ignores the pointer outside a drag', () => {
    pointer('pointermove', 150);
    pointer('pointerup', 150);
    expect(onResize).not.toHaveBeenCalled();
    expect(onResizeEnd).not.toHaveBeenCalled();
  });

  it.each([
    ['ArrowRight', 416],
    ['ArrowLeft', 384],
    ['Home', TEMPLATE_LIBRARY_MIN_WIDTH],
    ['End', 640],
  ])('resizes with %s', (key, width) => {
    act(() => {
      handle().dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true }),
      );
    });
    expect(onResizeEnd).toHaveBeenCalledWith(width);
  });

  it('goes back to the default width on a double click', () => {
    act(() => {
      handle().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(onResizeEnd).toHaveBeenCalledWith(TEMPLATE_LIBRARY_DEFAULT_WIDTH);
  });
});
