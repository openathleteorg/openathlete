/**
 * The screens left behind, kept as they looked. React unmounts a screen when
 * another one opens, but its DOM can still be shown: under the finger while
 * going back, and behind the screen that slides in. Nothing in it is live.
 */
interface LeftScreen {
  element: HTMLElement;
  scroll: number;
  /** Where the screen started, under its own top bar */
  top: number;
}

const MAX = 6;
const screens = new Map<string, LeftScreen>();

export function keepScreen(pathname: string, screen: LeftScreen) {
  screens.delete(pathname);
  screens.set(pathname, screen);
  // Each one holds its whole DOM: the oldest leaves first
  const [oldest] = screens.keys();
  if (screens.size > MAX) screens.delete(oldest);
}

export function forgetScreens() {
  screens.clear();
}

/** Puts a left screen on the page, below or above the live one. */
export function showScreen(
  pathname: string | undefined,
  layer: 'below' | 'above',
) {
  const screen = pathname ? screens.get(pathname) : undefined;
  if (!screen) return null;
  const frame = document.createElement('div');
  frame.inert = true;
  frame.setAttribute('aria-hidden', 'true');
  frame.dataset.leftScreen = layer;
  frame.className = 'app-left-screen';
  frame.style.top = `${screen.top}px`;
  screen.element.style.marginTop = `${-screen.scroll}px`;
  screen.element.style.transform = '';
  frame.append(screen.element);
  document.body.append(frame);
  return frame;
}

const TIMING = {
  duration: 340,
  easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
} as const;
/** How far the screen below waits to the left, as a share of the width */
export const PARALLAX = 0.28;

export function slide(element: HTMLElement, from: number, to: number) {
  return element.animate?.(
    [
      { transform: `translateX(${from * 100}%)` },
      { transform: `translateX(${to * 100}%)` },
    ],
    TIMING,
  );
}

export function reducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}
