import { fanSpecs } from '../island/render/fans';
import { FACES, FRAMES, type RiderLook, bikeSpecOf, riderSpecOf } from './look';
import { forgetModels, modelReady } from './model-builder';
import type { ModelTask } from './model-worker';

/**
 * The ride's models: the player's own rider and bike as the ride draws
 * them, the heads and the frames of the riders they will meet (who have
 * the player's build and a face of their own), and the fans at the cols.
 */
export function rideModels(look: RiderLook): ModelTask[] {
  const spec = riderSpecOf(look);
  const bike = bikeSpecOf(look);
  return [
    { kind: 'bike', spec: bike, detail: 'game' },
    { kind: 'rider', spec, detail: 'game' },
    // The other riders' frames, moulded once each
    ...FRAMES.filter((frame) => frame !== bike.frame).map(
      (frame): ModelTask => ({
        kind: 'bike',
        spec: bikeSpecOf({ ...look, frame }),
        detail: 'game',
      }),
    ),
    ...FACES.filter((face) => face !== spec.face).map((face): ModelTask => ({
      kind: 'rider',
      spec: { ...spec, face },
      detail: 'game',
    })),
    ...fanSpecs().map((fan): ModelTask => ({
      kind: 'rider',
      spec: fan,
      detail: 'game',
    })),
  ];
}

/**
 * Builds the ride's models ahead, while the rider is still on the menu.
 * Entering the world then finds them made, where it had to sculpt them
 * all behind the loading screen, twelve seconds of it on a first visit.
 *
 * Off the page, in the model workers: the menu never waits for them.
 * Returns how to stop: the look has changed, the models not begun are let
 * go.
 */
export function prewarmModels(look: RiderLook): () => void {
  const tasks = rideModels(look);
  for (const task of tasks) void modelReady(task, false);
  return () => forgetModels(tasks);
}

/** The ride's models made ready, now: the ride is about to be drawn */
export function rideModelsReady(look: RiderLook): Promise<void> {
  return Promise.all(rideModels(look).map((task) => modelReady(task))).then(
    () => undefined,
  );
}
