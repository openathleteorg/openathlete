import { buildBike } from './bike';
import { FACES, FRAMES, type RiderLook, bikeSpecOf, riderSpecOf } from './look';
import { buildRider } from './rider';

/**
 * Builds the ride's models ahead, while the rider is still on the menu:
 * their own rider and bike as the ride draws them, and the heads and the
 * frames of the riders they will meet. Entering the world then finds them made (the
 * builders keep their meshes), where it had to sculpt them all behind the
 * loading screen, twelve seconds of it on a first visit.
 *
 * One model at a time, each when the page is at rest, so the menu stays
 * alive between them; and never while the rider is using the menu (a
 * model holds the page for up to a second: a click in that second would
 * feel stuck), only once their hand has been still for a moment. Returns
 * how to stop: the ride has begun, the look has changed.
 */
/** A model is built only this long after the last click, key or scroll, ms */
const QUIET_MS = 1200;
const INPUTS = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;

export function prewarmModels(look: RiderLook): () => void {
  const spec = riderSpecOf(look);
  const bike = bikeSpecOf(look);
  const tasks: (() => void)[] = [
    () => buildBike(bike, 'game').dispose(),
    () => buildRider(spec, 'game').dispose(),
    // The other riders' frames, moulded once each
    ...FRAMES.filter((frame) => frame !== bike.frame).map(
      (frame) => () =>
        buildBike(bikeSpecOf({ ...look, frame }), 'game').dispose(),
    ),
    // The other riders have the player's build and a face of their own
    ...FACES.filter((face) => face !== spec.face).map(
      (face) => () => buildRider({ ...spec, face }, 'game').dispose(),
    ),
  ];
  let stopped = false;
  let handle = 0;
  let waiting = 0;
  let lastInput = -Infinity;
  const touched = () => {
    lastInput = performance.now();
  };
  for (const type of INPUTS)
    window.addEventListener(type, touched, { passive: true });
  const idle =
    typeof requestIdleCallback === 'function'
      ? (run: () => void) => requestIdleCallback(run, { timeout: 2500 })
      : (run: () => void) => window.setTimeout(run, 400);
  const cancel =
    typeof cancelIdleCallback === 'function'
      ? cancelIdleCallback
      : window.clearTimeout;
  const done = () => {
    for (const type of INPUTS) window.removeEventListener(type, touched);
  };
  const next = () => {
    if (stopped) return;
    if (!tasks.length) return done();
    // The rider is busy with the menu: later
    const quietFor = performance.now() - lastInput;
    if (quietFor < QUIET_MS) {
      waiting = window.setTimeout(() => {
        handle = idle(next);
      }, QUIET_MS - quietFor);
      return;
    }
    const task = tasks.shift()!;
    try {
      task();
    } catch {
      // Built when needed instead: this is only a head start
    }
    handle = idle(next);
  };
  handle = idle(next);
  return () => {
    stopped = true;
    cancel(handle);
    window.clearTimeout(waiting);
    done();
  };
}
