/** Smaller than any on-screen keyboard, larger than a browser's own bars */
const KEYBOARD_MIN_PX = 120;

/**
 * Publishes the height the keyboard covers as `--keyboard`: iOS slides it
 * over the page without resizing it, and sheets would end underneath.
 */
export function initKeyboardInset() {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const update = () => {
    const covered = window.innerHeight - viewport.height - viewport.offsetTop;
    // Zooming with two fingers shrinks the viewport too
    const open = viewport.scale === 1 && covered > KEYBOARD_MIN_PX;
    document.documentElement.style.setProperty(
      '--keyboard',
      open ? `${Math.round(covered)}px` : '0px',
    );
  };
  viewport.addEventListener('resize', update);
  viewport.addEventListener('scroll', update);
}
