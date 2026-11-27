import * as THREE from 'three';

/**
 * The built meshes, kept on the device. Sculpting and meshing a rider and
 * a bike takes several seconds, every time World opens, for the very same
 * shapes: the meshes are stored in IndexedDB as they are built, and the
 * next time are read back in a few tens of milliseconds.
 *
 * The player's models are built off the page, by workers (see
 * model-builder.ts): each worker has its own store, and hands the page
 * what a model is made of, built or read back, which the page holds in
 * memory. What the page builds itself goes into its own store.
 *
 * A stored mesh is only as good as the code that made it: the store is
 * named after MODEL_VERSION and emptied when it changes. A test holds the
 * version to the sources (model-cache.test.ts): a change to the models
 * that forgets to bump it fails there, never on a rider's device. Nothing
 * leaves the device, and without IndexedDB everything is built, as before.
 */
export const MODEL_VERSION = 2;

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

/** Plain data kept beside the meshes: a bike's blueprint (see bike.ts) */
export interface StoredRecord {
  record: unknown;
}

export type Stored = StoredGeometry | StoredRecord;

const isRecord = (value: Stored): value is StoredRecord => 'record' in value;

/** Where the meshes are kept: IndexedDB, or a stand-in in tests */
export interface ModelStore {
  all(): Promise<[string, Stored][]>;
  put(key: string, value: Stored): Promise<void>;
  clear(): Promise<void>;
}

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error('IndexedDB'));
  });
}

/** The store of one builder: the page's own, a worker's (`name` tells them apart) */
export function indexedDbStore(name = ''): ModelStore | null {
  if (typeof indexedDB === 'undefined') return null;
  const database = name ? `${DATABASE}-${name}` : DATABASE;
  let opened: Promise<IDBDatabase> | null = null;
  const open = () => {
    opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open(database, MODEL_VERSION);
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
        request(s.getAll() as IDBRequest<Stored[]>),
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
  private readonly records = new Map<string, unknown>();
  private loading: Promise<void> | null = null;
  private stored = 0;
  /** What was asked for since the last `take`, and what was handed over */
  private readonly used = new Set<string>();
  private readonly handed = new Set<string>();

  constructor(private store: ModelStore | null) {}

  /** Another store, before the first `prepare`: a worker's own */
  use(store: ModelStore | null) {
    this.store = store;
  }

  /** Reads back every mesh kept: before the first build, once */
  prepare(): Promise<void> {
    this.loading ??= (async () => {
      if (!this.store) return;
      try {
        const all = await this.store.all();
        this.stored = all.length;
        for (const [key, value] of all)
          if (isRecord(value)) this.records.set(key, value.record);
          else this.kept.set(key, restoreGeometry(value));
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
    /** Not for the page: a step towards something else that is kept */
    step = false,
  ): THREE.BufferGeometry {
    if (!step) this.used.add(key);
    const kept = this.kept.get(key);
    if (kept) return kept;
    const built = build();
    this.kept.set(key, built);
    this.keep(key, () => storeGeometry(built));
    return built;
  }

  /** Plain data kept under a key, else made now and kept for next time */
  record<T>(key: string, build: () => T): T {
    this.used.add(key);
    if (this.records.has(key)) return this.records.get(key) as T;
    const built = build();
    this.records.set(key, built);
    this.keep(key, () => ({ record: built }));
    return built;
  }

  /**
   * What the models asked for since the last call, as it is now, less what
   * was handed over before: a worker's answer to the page
   */
  take(): [string, Stored][] {
    const out: [string, Stored][] = [];
    for (const key of this.used) {
      if (this.handed.has(key)) continue;
      this.handed.add(key);
      const geometry = this.kept.get(key);
      if (geometry) out.push([key, storeGeometry(geometry)]);
      else if (this.records.has(key))
        out.push([key, { record: this.records.get(key) }]);
    }
    this.used.clear();
    return out;
  }

  /** What a worker built or read back, the page's own from now on */
  adopt(entries: [string, Stored][]) {
    for (const [key, value] of entries)
      if (isRecord(value)) {
        if (!this.records.has(key)) this.records.set(key, value.record);
      } else if (!this.kept.has(key))
        this.kept.set(key, restoreGeometry(value));
  }

  private keep(key: string, value: () => Stored) {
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
        await store.put(key, value());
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
 * kept, unless asked for (`localStorage['world.modelCache'] = '1'`). Read
 * on the page: a worker has no localStorage, and is told
 */
export const modelsKept = () => {
  if (!import.meta.env.DEV) return true;
  try {
    return localStorage.getItem('world.modelCache') === '1';
  } catch {
    return false;
  }
};

/** Without a store until its builder gives it one (see detail.ts) */
export const modelCache = new ModelCache(null);
