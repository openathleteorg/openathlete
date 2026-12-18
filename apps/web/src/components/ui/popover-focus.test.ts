// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

import { keepOpenWhenFocusReturnsToDialog } from './popover-focus';

function focusOutside(target: Element) {
  const event = { target, preventDefault: vi.fn() };
  keepOpenWhenFocusReturnsToDialog(
    event as unknown as Parameters<typeof keepOpenWhenFocusReturnsToDialog>[0],
  );
  return event.preventDefault;
}

describe('keepOpenWhenFocusReturnsToDialog', () => {
  it('keeps the popover open when a dialog takes focus back (Safari taps)', () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    expect(focusOutside(dialog)).toHaveBeenCalled();
  });

  it('still closes it when focus moves to a field', () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    const input = dialog.appendChild(document.createElement('input'));
    expect(focusOutside(input)).not.toHaveBeenCalled();
  });
});
