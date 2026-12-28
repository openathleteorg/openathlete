import { useEffect } from 'react';

/** Dragged further than this, or flicked, a sheet closes. */
const DISMISS_DISTANCE = 110;
const DISMISS_VELOCITY = 0.6;

const SHEETS = [
  '[data-slot="dialog-content"][data-sheet="bottom"]',
  '[data-slot="dropdown-menu-content"]',
  '[data-slot="dropdown-menu-sub-content"]',
  '[data-slot="context-menu-content"]',
  '[data-slot="context-menu-sub-content"]',
  '[data-slot="select-content"]',
  '[data-slot="popover-content"]',
].join(',');

/** What takes a vertical drag for itself */
const OWN_DRAG =
  'input, textarea, canvas, [role="slider"], [data-sheet-grabber], [data-no-sheet-drag], .leaflet-container, .maplibregl-map';

function scrolledInside(target: Element, sheet: Element) {
  for (
    let element: Element | null = target;
    element;
    element = element.parentElement
  ) {
    if (element.scrollTop > 0) return true;
    if (element === sheet) return false;
  }
  return false;
}

/**
 * Every bottom sheet of the app closes when its content is pulled down, once
 * scrolled to its top: dialogs, menus, lists and popovers alike. One listener
 * for all of them, since Radix draws them outside the screens.
 */
export function useSheetDrag() {
  useEffect(() => {
    let sheet: HTMLElement | null = null;
    let start = { x: 0, y: 0, time: 0 };
    let distance = 0;
    let decided = false;

    const onStart = (event: TouchEvent) => {
      sheet = null;
      const target = event.target as Element | null;
      if (event.touches.length !== 1 || !target?.closest) return;
      const found = target.closest<HTMLElement>(SHEETS);
      if (!found || target.closest(OWN_DRAG) || scrolledInside(target, found))
        return;
      const touch = event.touches[0];
      sheet = found;
      start = { x: touch.clientX, y: touch.clientY, time: event.timeStamp };
      distance = 0;
      decided = false;
    };
    const onMove = (event: TouchEvent) => {
      if (!sheet) return;
      const touch = event.touches[0];
      const dy = touch.clientY - start.y;
      if (!decided) {
        const dx = Math.abs(touch.clientX - start.x);
        if (Math.abs(dy) < 6 && dx < 6) return;
        if (dy <= dx) {
          sheet = null;
          return;
        }
        decided = true;
      }
      // Holds the content still while the sheet follows
      if (event.cancelable) event.preventDefault();
      distance = Math.max(0, dy);
      sheet.style.transition = 'none';
      sheet.style.transform = `translateY(${distance}px)`;
    };
    const onEnd = (event: TouchEvent) => {
      if (!sheet || !decided) return;
      const element = sheet;
      sheet = null;
      const velocity = distance / Math.max(1, event.timeStamp - start.time);
      element.style.transition = 'transform 0.2s ease-out';
      if (
        event.type === 'touchend' &&
        (distance > DISMISS_DISTANCE || velocity > DISMISS_VELOCITY)
      ) {
        // Radix closes the topmost layer on Escape, and restores the focus
        window.setTimeout(() => {
          element.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
          );
          // Still open: the dialog asked something first, or refused
          window.setTimeout(() => {
            if (element.dataset.state === 'open') element.style.transform = '';
          }, 60);
        }, 0);
      } else {
        element.style.transform = '';
      }
    };
    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onEnd);
    document.addEventListener('touchcancel', onEnd);
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', onEnd);
    };
  }, []);
}
