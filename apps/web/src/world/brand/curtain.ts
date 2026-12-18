/** ms for the curtain to cover the screen */
const RISE_MS = 260;

/**
 * Opens World with its curtain: a night-blue panel grows from the door the
 * rider clicked to the whole screen, then the page changes underneath. The
 * World page starts on the same night blue, so nothing flashes.
 */
export function riseCurtain(from: HTMLElement, go: () => void) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return go();
  const rect = from.getBoundingClientRect();
  const curtain = document.createElement('div');
  curtain.className = 'w-curtain';
  curtain.setAttribute('aria-hidden', 'true');
  Object.assign(curtain.style, {
    inset: '0',
    borderRadius: getComputedStyle(from).borderRadius,
  });
  document.body.append(curtain);
  const right = window.innerWidth - rect.right;
  const bottom = window.innerHeight - rect.bottom;
  const animation = curtain.animate(
    [
      {
        clipPath: `inset(${rect.top}px ${right}px ${bottom}px ${rect.left}px round 16px)`,
      },
      { clipPath: 'inset(0 0 0 0 round 0)' },
    ],
    { duration: RISE_MS, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' },
  );
  const done = () => {
    go();
    // The World page paints the same colour: let it take over, then leave
    setTimeout(() => curtain.remove(), 400);
  };
  animation.addEventListener('finish', done, { once: true });
  animation.addEventListener('cancel', done, { once: true });
}
