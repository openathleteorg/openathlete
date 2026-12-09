import { buildBike } from './bike';
import { type Detail, prepareDetail } from './detail';
import { type Stored, indexedDbStore, modelCache } from './model-cache';
import { buildRider } from './rider';
import type { BikeSpec, RiderSpec } from './spec';

/**
 * Builds riders and bikes off the page. Sculpting and meshing one takes a
 * second or two of solid work: on the page, the menu froze for as long,
 * model after model. Here it holds nothing up. The worker answers with
 * what the model is made of (its meshes, a bike's blueprint), built now or
 * read back from its store, and the page puts it together in a few
 * milliseconds.
 */
export type ModelTask =
  | { kind: 'rider'; spec: RiderSpec; detail: Detail }
  | { kind: 'bike'; spec: BikeSpec; detail: Detail };

export interface ModelRequest {
  id: number;
  task: ModelTask;
  /** The worker's store on the device, or null to keep nothing */
  store: string | null;
}

export interface ModelAnswer {
  id: number;
  /** What the model is made of that the page has not been given yet */
  made: [string, Stored][];
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<ModelRequest>) => void) | null;
  postMessage(answer: ModelAnswer): void;
};

let ready: Promise<void> | null = null;
let queue = Promise.resolve();

async function build({ id, task, store }: ModelRequest) {
  ready ??= (() => {
    modelCache.use(store ? indexedDbStore(store) : null);
    return prepareDetail();
  })();
  await ready;
  try {
    const model =
      task.kind === 'rider'
        ? buildRider(task.spec, task.detail)
        : buildBike(task.spec, task.detail);
    model.dispose();
  } catch {
    // The page builds it itself when it needs it: an empty answer
  }
  scope.postMessage({ id, made: modelCache.take() });
}

scope.onmessage = ({ data }) => {
  queue = queue.then(() => build(data));
};
