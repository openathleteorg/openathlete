import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MODEL_VERSION,
  ModelCache,
  type ModelStore,
  type Stored,
  type StoredGeometry,
  restoreGeometry,
  storeGeometry,
} from './model-cache';

function memoryStore() {
  const kept = new Map<string, Stored>();
  const store: ModelStore & { kept: typeof kept; clears: number } = {
    kept,
    clears: 0,
    all: async () => [...kept.entries()],
    put: async (key, value) => {
      kept.set(key, value);
    },
    clear: async () => {
      store.clears += 1;
      kept.clear();
    },
  };
  return store;
}

const triangle = () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
  );
  g.setAttribute(
    'skinIndex',
    new THREE.Uint16BufferAttribute([1, 2, 0, 0, 1, 2, 0, 0, 3, 2, 0, 0], 4),
  );
  g.setIndex([0, 1, 2]);
  return g;
};

describe('the models kept on the device', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('come back as they were stored, every attribute and its type', () => {
    const back = restoreGeometry(storeGeometry(triangle()));
    expect(Array.from(back.getAttribute('position').array)).toEqual([
      0, 0, 0, 1, 0, 0, 0, 1, 0,
    ]);
    expect(back.getAttribute('skinIndex').array).toBeInstanceOf(Uint16Array);
    expect(back.getAttribute('skinIndex').itemSize).toBe(4);
    expect(Array.from(back.getIndex()!.array)).toEqual([0, 1, 2]);
    expect(back.boundingSphere).not.toBeNull();
  });

  it('are built once, then read back the next time World opens', async () => {
    const store = memoryStore();
    const first = new ModelCache(store);
    await first.prepare();
    const build = vi.fn(triangle);
    const made = first.geometry('body|1.780|game', build);
    expect(first.geometry('body|1.780|game', build)).toBe(made);
    expect(build).toHaveBeenCalledTimes(1);
    // Stored once the page is at rest, with what was added meanwhile
    made.setAttribute('extra', new THREE.Float32BufferAttribute([1, 2, 3], 1));
    await vi.runAllTimersAsync();
    expect(
      (
        store.kept.get('body|1.780|game') as StoredGeometry | undefined
      )?.attributes.map((a) => a.name),
    ).toContain('extra');

    const second = new ModelCache(store);
    await second.prepare();
    const again = vi.fn(triangle);
    const read = second.geometry('body|1.780|game', again);
    expect(again).not.toHaveBeenCalled();
    expect(read.getAttribute('position').count).toBe(3);
  });

  it('build as before when there is no store, or it fails', async () => {
    const none = new ModelCache(null);
    await none.prepare();
    expect(none.geometry('a', triangle).getAttribute('position').count).toBe(3);

    const broken = new ModelCache({
      all: () => Promise.reject(new Error('no IndexedDB')),
      put: () => Promise.reject(new Error('quota')),
      clear: () => Promise.reject(new Error('gone')),
    });
    await expect(broken.prepare()).resolves.toBeUndefined();
    expect(broken.geometry('a', triangle).getAttribute('position').count).toBe(
      3,
    );
    await vi.runAllTimersAsync();
  });

  it('keep plain data too: a bike’s blueprint', async () => {
    const store = memoryStore();
    const first = new ModelCache(store);
    await first.prepare();
    const build = vi.fn(() => ({ groups: ['frame'], crank: 0.17 }));
    expect(first.record('bike|aero|game', build)).toEqual(
      first.record('bike|aero|game', build),
    );
    expect(build).toHaveBeenCalledTimes(1);
    await vi.runAllTimersAsync();

    const second = new ModelCache(store);
    await second.prepare();
    const again = vi.fn(() => ({ groups: [], crank: 0 }));
    expect(second.record('bike|aero|game', again).crank).toBe(0.17);
    expect(again).not.toHaveBeenCalled();
  });

  it('hand a worker’s work to the page, each piece once', async () => {
    const worker = new ModelCache(null);
    await worker.prepare();
    worker.geometry('body', triangle);
    // A step towards something else that is kept: not for the page
    worker.geometry('mould', triangle, true);
    worker.record('bike', () => ({ crank: 0.17 }));
    const made = worker.take();
    expect(made.map(([key]) => key).sort()).toEqual(['bike', 'body']);
    // Asked for again by the next model: the page has it already
    worker.geometry('body', triangle);
    worker.geometry('head', triangle);
    expect(worker.take().map(([key]) => key)).toEqual(['head']);

    // The page builds nothing of what it was handed
    const page = new ModelCache(null);
    page.adopt(made);
    const build = vi.fn(triangle);
    expect(page.geometry('body', build).getAttribute('position').count).toBe(3);
    expect(page.record('bike', () => ({ crank: 0 })).crank).toBe(0.17);
    expect(build).not.toHaveBeenCalled();
  });

  it('start again rather than grow without end', async () => {
    const store = memoryStore();
    for (let i = 0; i < 80; i += 1)
      store.kept.set(`old-${i}`, storeGeometry(triangle()));
    const cache = new ModelCache(store);
    await cache.prepare();
    cache.geometry('new', triangle);
    await vi.runAllTimersAsync();
    expect(store.clears).toBe(1);
    expect([...store.kept.keys()]).toEqual(['new']);
  });
});

/**
 * A mesh kept on a device is only as good as the code that made it. This
 * holds MODEL_VERSION to the sources of everything kept: change one of
 * them and the test fails until the version is raised (the devices then
 * build afresh) and the fingerprint below is updated.
 */
describe('MODEL_VERSION', () => {
  const SOURCES = [
    'anatomy.ts',
    'bike.ts',
    'detail.ts',
    'extremities.ts',
    'gear.ts',
    'head.ts',
    'mesher.ts',
    // The heads the helmets and the glasses are fitted to
    'people.ts',
    'rider.ts',
    'sdf.ts',
    'solid.ts',
    'sweep.ts',
  ];
  const FINGERPRINT = { version: 6, sources: '20baa46b6b84f0a5' };

  it('is raised whenever a kept model’s source changes', () => {
    const hash = createHash('sha256');
    for (const file of SOURCES)
      hash.update(
        readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8'),
      );
    const sources = hash.digest('hex').slice(0, 16);
    expect(
      { version: MODEL_VERSION, sources },
      'A model source changed: raise MODEL_VERSION in model-cache.ts, then set FINGERPRINT here to the new version and this hash',
    ).toEqual(FINGERPRINT);
  });
});
