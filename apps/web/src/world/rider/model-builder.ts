import type { Detail } from './detail';
import { buildsOffPage } from './detail';
import { type RiderLook, bikeSpecOf, riderSpecOf } from './look';
import { modelCache, modelsKept } from './model-cache';
import type { ModelAnswer, ModelRequest, ModelTask } from './model-worker';
import { hairModels, hairReady } from './people';

/**
 * The page's side of the model workers (see model-worker.ts): asks for a
 * rider or a bike, and hears when what it is made of is in the page's
 * cache. `buildRider` and `buildBike` then only assemble it.
 *
 * Two workers, one for riders and one for bikes: a rider's parts are
 * shared between riders (the body under every face), so one worker builds
 * them all in turn and never the same part twice; and a rider and a bike
 * are made side by side.
 *
 * Never needed: without workers, or should one fail, the promise resolves
 * and the page builds the model itself when it draws it, as it always did.
 */
interface Job {
  id: number;
  key: string;
  task: ModelTask;
  /** Wanted now (the rider shown), not for later (the ride's models) */
  urgent: boolean;
  done: () => void;
}

class Lane {
  private worker: Worker | null = null;
  private dead = false;
  private readonly waiting: Job[] = [];
  private current: Job | null = null;

  constructor(private readonly kind: ModelTask['kind']) {}

  add(job: Job) {
    if (this.dead) return job.done();
    // Before what is only wanted later, after what is wanted now
    const at = job.urgent
      ? this.waiting.findIndex((other) => !other.urgent)
      : -1;
    if (at < 0) this.waiting.push(job);
    else this.waiting.splice(at, 0, job);
    this.next();
  }

  /** Lets go of what was only wanted for later and has not begun */
  drop(ids: Set<number>): Job[] {
    const dropped: Job[] = [];
    for (let i = this.waiting.length - 1; i >= 0; i -= 1) {
      const job = this.waiting[i];
      if (job.urgent || !ids.has(job.id)) continue;
      this.waiting.splice(i, 1);
      dropped.push(job);
      job.done();
    }
    return dropped;
  }

  /** A model asked for later is wanted now */
  hurry(id: number) {
    const at = this.waiting.findIndex((job) => job.id === id);
    if (at < 0) return;
    const [job] = this.waiting.splice(at, 1);
    job.urgent = true;
    this.add(job);
  }

  private fail() {
    this.dead = true;
    this.worker?.terminate();
    this.worker = null;
    this.current?.done();
    this.current = null;
    for (const job of this.waiting.splice(0)) job.done();
  }

  private next() {
    if (this.current || !this.waiting.length) return;
    try {
      this.worker ??= this.start();
    } catch {
      return this.fail();
    }
    const job = this.waiting.shift()!;
    this.current = job;
    const request: ModelRequest = {
      id: job.id,
      task: job.task,
      store: modelsKept() ? this.kind : null,
    };
    this.worker.postMessage(request);
  }

  private start() {
    const worker = new Worker(new URL('./model-worker.ts', import.meta.url), {
      type: 'module',
      name: `world-${this.kind}`,
    });
    worker.onmessage = ({ data }: MessageEvent<ModelAnswer>) => {
      modelCache.adopt(data.made);
      const job = this.current;
      this.current = null;
      if (job?.id === data.id) job.done();
      this.next();
    };
    worker.onerror = () => this.fail();
    return worker;
  }
}

const lanes: Record<ModelTask['kind'], Lane> = {
  rider: new Lane('rider'),
  bike: new Lane('bike'),
};

/** Each model asked for so far: its job and when it is done */
const asked = new Map<string, { id: number; ready: Promise<void> }>();
let count = 0;

const signature = (task: ModelTask) => JSON.stringify(task);

/**
 * A model made ready: resolves once the page holds everything it is made
 * of. `urgent` goes before what was asked for later
 */
export function modelReady(task: ModelTask, urgent = true): Promise<void> {
  if (!buildsOffPage()) return Promise.resolve();
  const key = signature(task);
  const before = asked.get(key);
  if (before) {
    if (urgent) lanes[task.kind].hurry(before.id);
    return before.ready;
  }
  count += 1;
  const id = count;
  const ready = new Promise<void>((done) =>
    lanes[task.kind].add({ id, key, task, urgent, done }),
  );
  asked.set(key, { id, ready });
  return ready;
}

/** A look's rider and bike, made ready at a detail */
export function lookReady(
  look: RiderLook,
  detail: Detail,
  urgent = true,
): Promise<void> {
  const spec = riderSpecOf(look);
  return Promise.all([
    modelReady({ kind: 'rider', spec, detail }, urgent),
    // Read with the rest, so the rider shows with it on (without it, the
    // scalp is painted: see buildRider)
    ...hairModels(spec).map((hair) =>
      hairReady(hair, spec.face).catch(() => undefined),
    ),
    modelReady({ kind: 'bike', spec: bikeSpecOf(look), detail }, urgent),
  ]).then(() => undefined);
}

/**
 * Lets go of models asked for later that have not begun (the look has
 * changed since): asked again, they are built then
 */
export function forgetModels(tasks: ModelTask[]) {
  const ids = new Set<number>();
  for (const task of tasks) {
    const key = signature(task);
    const before = asked.get(key);
    if (!before) continue;
    ids.add(before.id);
  }
  for (const lane of Object.values(lanes))
    for (const job of lane.drop(ids)) asked.delete(job.key);
}
