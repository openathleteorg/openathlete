import * as THREE from 'three';

/**
 * The built meshes, kept on the device. Sculpting and meshing a rider and
 * a bike takes several seconds, every time World opens, for the very same
 * shapes: the meshes are stored in IndexedDB as they are built, and the
 * next time are read back in a few tens of milliseconds.
 *
 * A stored mesh is only as good as the code that made it: the store is
 * named after MODEL_VERSION and emptied when it changes. A test holds the
 * version to the sources (model-cache.test.ts): a change to the models
 * that forgets to bump it fails there, never on a rider's device. Nothing
 * leaves the device, and without IndexedDB everything is built, as before.
 */
export const MODEL_VERSION = 1;

const DATABASE = 'openathlete-world-models';
const STORE = 'geometry';
/** Past this many meshes the store starts again: looks tried and left */
const MOST = 80;

interface StoredAttribute {
  name: string;
  array: THREE.TypedArray;
  itemSize: number;
  normalized: boolean;
}

export interface StoredGeometry {
  attributes: StoredAttribute[];
  index: THREE.TypedArray | null;
}

export function storeGeometry(geometry: THREE.BufferGeometry): StoredGeometry {
  return {
    attributes: Object.entries(geometry.attributes).map(([name, a]) => ({
      name,
      array: (a as THREE.BufferAttribute).array,
      itemSize: a.itemSize,
      normalized: a.normalized,
    })),
    index: geometry.getIndex()?.array ?? null,
  };
}

export function restoreGeometry(stored: StoredGeometry): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  for (const a of stored.attributes)
    geometry.setAttribute(
      a.name,
      new THREE.BufferAttribute(a.array, a.itemSize, a.normalized),
    );
  if (stored.index)
    geometry.setIndex(new THREE.BufferAttribute(stored.index, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

/** Where the meshes are kept: IndexedDB, or a stand-in in tests */
export interface ModelStore {
  all(): Promise<[string, StoredGeometry][]>;
  put(key: string, value: StoredGeometry): Promise<void>;
  clear(): Promise<void>;
}

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error('IndexedDB'));
  });
}

function indexedDbStore(): ModelStore | null {
  if (typeof indexedDB === 'undefined') return null;
  let opened: Promise<IDBDatabase> | null = null;
  const open = () => {
    opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open(DATABASE, MODEL_VERSION);
      r.onupgradeneeded = () => {
        // Another version's meshes: gone with their store
        for (const name of Array.from(r.result.objectStoreNames))
          r.result.deleteObjectStore(name);
        r.result.createObjectStore(STORE);
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error ?? new Error('IndexedDB'));
    });
    return opened;
  };
  const store = async (mode: IDBTransactionMode) =>
    (await open()).transaction(STORE, mode).objectStore(STORE);
  return {
    async all() {
      const s = await store('readonly');
      const [keys, values] = await Promise.all([
        request(s.getAllKeys()),
        request(s.getAll() as IDBRequest<StoredGeometry[]>),
      ]);
      return keys.map((key, i) => [String(key), values[i]]);
    },
    async put(key, value) {
      await request((await store('readwrite')).put(value, key));
    },
    async clear() {
      await request((await store('readwrite')).clear());
    },
  };
}

export class ModelCache {
  private readonly kept = new Map<string, THREE.BufferGeometry>();
  private loading: Promise<void> | null = null;
  private stored = 0;

  constructor(private readonly store: ModelStore | null) {}

  /** Reads back every mesh kept: before the first build, once */
  prepare(): Promise<void> {
    this.loading ??= (async () => {
      if (!this.store) return;
      try {
        const all = await this.store.all();
        this.stored = all.length;
        for (const [key, value] of all)
          this.kept.set(key, restoreGeometry(value));
      } catch {
        // Built instead: a cache is never needed
      }
    })();
    return this.loading;
  }

  /** The mesh kept under a key, else built now and kept for next time */
  geometry(
    key: string,
    build: () => THREE.BufferGeometry,
  ): THREE.BufferGeometry {
    const kept = this.kept.get(key);
    if (kept) return kept;
    const built = build();
    this.kept.set(key, built);
    this.keep(key, built);
    return built;
  }

  private keep(key: string, geometry: THREE.BufferGeometry) {
    const { store } = this;
    if (!store) return;
    // After the build, when the page is at rest: the mesh as it is then,
    // with what its user added to it (a head's skin weights)
    const write = async () => {
      try {
        if (this.stored >= MOST) {
          await store.clear();
          this.stored = 0;
        }
        this.stored += 1;
        await store.put(key, storeGeometry(geometry));
      } catch {
        // Full, private browsing: built again next time
      }
    };
    if (typeof requestIdleCallback === 'function')
      requestIdleCallback(() => void write(), { timeout: 4000 });
    else setTimeout(() => void write(), 1500);
  }
}

/**
 * In development the models' code changes under the page: nothing is
 * kept, unless asked for (`localStorage['world.modelCache'] = '1'`)
 */
const enabled = () => {
  if (!import.meta.env.DEV) return true;
  try {
    return localStorage.getItem('world.modelCache') === '1';
  } catch {
    return false;
  }
};

export const modelCache = new ModelCache(enabled() ? indexedDbStore() : null);
