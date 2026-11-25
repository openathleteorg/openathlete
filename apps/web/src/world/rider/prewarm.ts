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
 * alive between them. Returns how to stop: the ride has begun, the look
 * has changed.
 */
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
  const idle =
    typeof requestIdleCallback === 'function'
      ? (run: () => void) => requestIdleCallback(run, { timeout: 2500 })
      : (run: () => void) => window.setTimeout(run, 400);
  const cancel =
    typeof cancelIdleCallback === 'function'
      ? cancelIdleCallback
      : window.clearTimeout;
  const next = () => {
    if (stopped) return;
    const task = tasks.shift();
    if (!task) return;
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
  };
}
