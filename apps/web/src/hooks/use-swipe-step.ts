import {
  type TouchPoint,
  horizontalSwipe,
} from '@/components/calendar/utils/swipe';
import { reducedMotion } from '@/components/mobile/screen-stack';
import { hapticTap } from '@/utils/haptics';
import { type TouchEvent, useRef } from 'react';

/** Left to the swipe that goes back to the previous screen */
const EDGE = 28;
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';

interface P {
  /** 1 for the next period, -1 for the previous one */
  onStep: (direction: -1 | 1) => void;
  /** A pull down (1) or a push up (-1) on the same element */
  onPull?: (direction: -1 | 1) => void;
  enabled?: boolean;
}

/**
 * Steps through periods with the finger: the content follows it, then the
 * next period slides in from the side it was on. Spread the result on the
 * element that moves.
 */
export function useSwipeStep<T extends HTMLElement>({
  onStep,
  onPull,
  enabled = true,
}: P) {
  const ref = useRef<T>(null);
  const start = useRef<TouchPoint | null>(null);
  const sideways = useRef(false);

  const enter = (from: number, faded: boolean) => {
    const element = ref.current;
    if (!element) return;
    element.style.transform = '';
    if (reducedMotion()) return;
    element.animate?.(
      [
        { transform: `translateX(${from}px)`, opacity: faded ? 0 : 1 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: 280, easing: EASE },
    );
  };

  if (!enabled) return { ref };
  return {
    ref,
    onTouchStart: (event: TouchEvent) => {
      const touch = event.touches[0];
      sideways.current = false;
      start.current =
        event.touches.length === 1 && touch.clientX > EDGE
          ? { x: touch.clientX, y: touch.clientY }
          : null;
    },
    onTouchMove: (event: TouchEvent) => {
      if (!start.current || !ref.current) return;
      const touch = event.touches[0];
      const dx = touch.clientX - start.current.x;
      if (!sideways.current) {
        const dy = Math.abs(touch.clientY - start.current.y);
        if (Math.abs(dx) < 10 || Math.abs(dx) < dy * 1.5) return;
        sideways.current = true;
      }
      ref.current.style.transform = `translateX(${dx * 0.6}px)`;
    },
    onTouchEnd: (event: TouchEvent) => {
      const from = start.current;
      start.current = null;
      if (!from) return;
      const touch = event.changedTouches[0];
      const direction = horizontalSwipe(from, {
        x: touch.clientX,
        y: touch.clientY,
      });
      if (direction) {
        hapticTap();
        onStep(direction);
        // Once the new period is drawn in place of the one swiped away
        requestAnimationFrame(() => enter(direction * 120, true));
        return;
      }
      if (sideways.current) enter((touch.clientX - from.x) * 0.6, false);
      const dy = touch.clientY - from.y;
      if (!sideways.current && onPull && Math.abs(dy) > 28) {
        hapticTap();
        onPull(dy > 0 ? 1 : -1);
      }
    },
    onTouchCancel: () => {
      start.current = null;
      if (ref.current) ref.current.style.transform = '';
    },
    style: { touchAction: 'pan-y' } as const,
  };
}
