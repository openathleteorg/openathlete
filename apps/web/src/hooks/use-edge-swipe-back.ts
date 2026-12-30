import {
  PARALLAX,
  reducedMotion,
  showScreen,
} from '@/components/mobile/screen-stack';
import { isIOS } from '@/utils/capacitor';
import { hapticTap } from '@/utils/haptics';
import { type RefObject, useEffect, useRef } from 'react';

const EDGE = 28;
/** Past this share of the width, or flicked faster than this (px/ms) */
const COMMIT_SHARE = 0.4;
const COMMIT_VELOCITY = 0.45;

interface P {
  enabled: boolean;
  screen: RefObject<HTMLElement | null>;
  /** The screen found under this one, kept by the screen stack */
  previousPath: () => string | undefined;
  onBack: () => void;
}

/**
 * The iOS swipe from the left edge. A browser has its own, so only the app
 * adds it. The previous screen shows under the finger; both follow it
 * through transforms written directly for each frame of the gesture.
 */
export function useEdgeSwipeBack({ enabled, screen, previousPath, onBack }: P) {
  const latest = useRef({ onBack, previousPath });
  latest.current = { onBack, previousPath };

  useEffect(() => {
    if (!enabled || !isIOS()) return;
    let start: { x: number; y: number } | null = null;
    let last = { x: 0, time: 0 };
    let velocity = 0;
    let dx = 0;
    let moving = false;
    let below: HTMLElement | null = null;

    const place = (distance: number, animated: boolean) => {
      const element = screen.current;
      if (!element) return;
      const share = distance / window.innerWidth;
      const transition = animated
        ? 'transform 0.26s cubic-bezier(0.32, 0.72, 0, 1)'
        : 'none';
      element.style.transition = transition;
      element.style.transform = `translateX(${distance}px)`;
      const content = below?.firstElementChild as HTMLElement | null;
      if (content) {
        content.style.transition = transition;
        content.style.transform = `translateX(${(share - 1) * PARALLAX * 100}%)`;
      }
    };
    const settle = (after: () => void) =>
      window.setTimeout(after, reducedMotion() ? 0 : 260);
    const clear = () => {
      const element = screen.current;
      element?.classList.remove('app-screen-moving');
      if (element) {
        element.style.transition = '';
        element.style.transform = '';
      }
      below?.remove();
      below = null;
    };

    const onStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      start =
        touch.clientX <= EDGE && event.touches.length === 1
          ? { x: touch.clientX, y: touch.clientY }
          : null;
      moving = false;
      dx = 0;
      velocity = 0;
    };
    const onMove = (event: TouchEvent) => {
      if (!start) return;
      const touch = event.touches[0];
      dx = Math.max(0, touch.clientX - start.x);
      if (!moving) {
        // A scroll that began near the edge stays a scroll
        if (Math.abs(touch.clientY - start.y) > dx) {
          start = null;
          return;
        }
        if (dx < 8) return;
        moving = true;
        below = showScreen(latest.current.previousPath(), 'below');
        screen.current?.classList.add('app-screen-moving');
      }
      const elapsed = event.timeStamp - last.time;
      if (elapsed > 0) velocity = (touch.clientX - last.x) / elapsed;
      last = { x: touch.clientX, time: event.timeStamp };
      place(dx, false);
    };
    const onEnd = (event: TouchEvent) => {
      if (!start) return;
      start = null;
      if (!moving) return;
      const committed =
        event.type === 'touchend' &&
        (dx > window.innerWidth * COMMIT_SHARE || velocity > COMMIT_VELOCITY);
      if (!committed) {
        place(0, true);
        settle(clear);
        return;
      }
      hapticTap();
      place(window.innerWidth, true);
      settle(() => {
        latest.current.onBack();
        // The live screen has been drawn over its picture by then
        window.setTimeout(clear, 80);
      });
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
    };
  }, [enabled, screen]);
}
