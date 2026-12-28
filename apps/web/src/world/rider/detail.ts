import { MeshoptSimplifier } from 'meshoptimizer';
import * as THREE from 'three';

import { indexedDbStore, modelCache, modelsKept } from './model-cache';
import { preparePeople } from './people';

/**
 * How much of the rider and the bike is drawn. What is built here (the
 * bike, the helmets, the shoes) always is at full detail, from their sculptures and sweeps: that is their
 * source, the one to improve. Each mesh is then reduced to its budget
 * below, as the last step, so a better source gives a better reduced
 * model with nothing to redo.
 *
 * - `full`: the source as built, for working on the models (the garage's
 *   "Détail : source")
 * - `high`: close up, the rider editor and the garage
 * - `low`: a little further off
 * - `game`: in the world, seen from the chase camera a few metres behind,
 *   where the rider fills a corner of the screen: the lightest that still
 *   reads as the same rider
 *
 * To work on a part: look at it in `full`, change its sculpture, then
 * check it in `high` and `low`; if a detail is lost, raise its budget here.
 */
export type Detail = 'full' | 'high' | 'low' | 'game';

/** Triangles each part may keep, at each detail */
export const BUDGETS = {
  // The rider's shoes; the body, the head and the hair come from their
  // files at each detail (see people.ts)
  shoe: { high: 6500, low: 1100, game: 950 },
  // The gear is built coarser instead (see FINENESS), never reduced
  helmet: { high: Infinity, low: Infinity, game: Infinity },
  glasses: { high: Infinity, low: Infinity, game: Infinity },
  // The bike: the moulded frame and fork, each material's merged parts
  frame: { high: 16000, low: 5000, game: 2200 },
  fork: { high: 5000, low: 1200, game: 500 },
  tyre: { high: 5000, low: 1000, game: 500 },
  // (Its knobs take their share: the casing keeps its edge on the rim)
  gravel: { high: 14000, low: 1000, game: 500 },
  wheel: { high: 6800, low: 1500, game: 700 },
  // (Close up, one bike fills the screen: its chain's links, its levers)
  parts: { high: 11000, low: 1200, game: 500 },
  // The forged and moulded pieces, each: the cockpit, a crank arm; a hood;
  // a derailleur's body
  forged: { high: 5000, low: 900, game: 340 },
  mech: { high: 2600, low: 420, game: 150 },
  hood: { high: 2200, low: 420, game: 170 },
} as const satisfies Record<string, Record<Exclude<Detail, 'full'>, number>>;

export type Budgeted = keyof typeof BUDGETS;

/**
 * The gear's sheets (helmets, glasses) are cut and assembled pieces the
 * simplifier cannot reduce well: they are built coarser instead, this
 * fraction of their source's resolution, front to back (u) and across
 * (v). Across stays finer: the fins between a road helmet's vents run
 * front to back and are only a few cells wide
 */
export const FINENESS: Record<Detail, { u: number; v: number }> = {
  full: { u: 1, v: 1 },
  high: { u: 0.45, v: 0.9 },
  low: { u: 0.3, v: 0.82 },
  game: { u: 0.22, v: 0.55 },
};

/**
 * The most a reduction may move the surface, of the mesh's size: past it,
 * a part keeps more triangles than its budget rather than lose its shape
 * (a spoke, a lens's rim, the lips)
 */
const MAX_ERROR: Record<Exclude<Detail, 'full'>, number> = {
  high: 0.004,
  // Seen from further off: more may go
  low: 0.012,
  // A sprocket's teeth, a spoke's blade may go: they are a pixel or two
  game: 0.03,
};

/**
 * How far the bike's built parts may stray from their shape as written,
 * m (see sweep.ts): its wheels, tubes and cranks are built light for the
 * distance they are seen from, their outlines clean, rather than reduced
 * afterwards. A wheel stays round at 1.5 mm: 33 sides
 */
export const TOLERANCE: Record<Detail, number> = {
  full: 0,
  high: 0,
  low: 0.0006,
  game: 0.0015,
};

/** An eyeball's rings and segments round it */
export const EYE_SEGMENTS: Record<Detail, [number, number]> = {
  full: [40, 28],
  high: [32, 22],
  low: [20, 14],
  game: [12, 8],
};

let ready = false;
let loading: Promise<void> | null = null;

/** The models are built off the page where the browser has workers */
export const buildsOffPage = () =>
  typeof Worker !== 'undefined' && typeof document !== 'undefined';

/**
 * Loads the simplifier (WebAssembly). Until it is, models come out at full
 * detail: reducing is an optimisation, never a requirement
 */
export function prepareDetail(): Promise<void> {
  if (!loading) {
    // The page keeps what it builds itself (the riders met on the road,
    // the fans); a worker was given its own store (see model-worker.ts)
    if (typeof document !== 'undefined')
      modelCache.use(modelsKept() ? indexedDbStore() : null);
    loading = Promise.all([
      MeshoptSimplifier.supported
        ? MeshoptSimplifier.ready.then(() => {
            ready = true;
          })
        : Promise.resolve(),
      // The meshes built before, read back (see model-cache.ts)
      modelCache.prepare(),
      preparePeople(),
    ]).then(() => undefined);
  }
  return loading;
}

/** The triangles a part may keep at a detail, or Infinity */
export const budgetOf = (part: Budgeted, detail: Detail) =>
  detail === 'full'
    ? { triangles: Infinity, error: 0, sloppy: false }
    : {
        triangles: BUDGETS[part][detail],
        error: MAX_ERROR[detail],
        // Never the helmet: merged on a grid its shell comes out torn, and
        // it is the nearest thing to the camera all ride long. It keeps
        // what its coarser sheets give (see FINENESS), some 12,000
        sloppy: detail === 'game' && part !== 'helmet' && part !== 'shoe',
      };

/**
 * A geometry reduced to a number of triangles, as faithfully as it can:
 * the shape first, then its normals, colours and paint regions, its open
 * edges (where a part meets another, a seam, a cut) left where they are.
 * Every attribute is kept, skinning included: the kept vertices are a
 * subset of the source's
 */
export function reduce(
  geometry: THREE.BufferGeometry,
  {
    triangles,
    error,
    sloppy = false,
  }: {
    triangles: number;
    error: number;
    /**
     * Past the careful reduction, still well over budget: merge what is
     * left on a grid (a chain's links, a cassette's sprockets, many small
     * closed pieces the careful one cannot take apart)
     */
    sloppy?: boolean;
  },
): THREE.BufferGeometry {
  const position = geometry.getAttribute('position');
  if (!ready || !Number.isFinite(triangles)) return geometry;
  const index = geometry.getIndex();
  const corners = index ? index.count : position.count;
  if (corners / 3 <= triangles) return geometry;
  const count = position.count;
  const positions = new Float32Array(count * 3);
  for (let v = 0; v < count; v += 1)
    positions.set(
      [position.getX(v), position.getY(v), position.getZ(v)],
      v * 3,
    );
  // Welded by position: swept and extruded parts repeat a vertex where
  // their shading is split (a seam, a sharp edge, a cap), and the
  // simplifier would take each such split for an open edge it must keep
  // (to a fiftieth of a millimetre: pieces cut and assembled apart, as the
  // helmets' sheets are, meet only that closely). Never across a change of
  // colour or of paint: that edge must stay where it is
  const colour = geometry.getAttribute('color');
  const region = geometry.getAttribute('region');
  const snap = (x: number) => Math.round(x * 50000);
  const keys = new Map<string, number>();
  const weld = new Uint32Array(count);
  for (let v = 0; v < count; v += 1) {
    let key = `${snap(positions[v * 3])},${snap(positions[v * 3 + 1])},${snap(positions[v * 3 + 2])}`;
    if (colour)
      key += `|${Math.round(colour.getX(v) * 255)},${Math.round(colour.getY(v) * 255)},${Math.round(colour.getZ(v) * 255)}`;
    if (region)
      key += `|${Math.round(region.getX(v) * 20)},${Math.round(region.getY(v) * 20)},${Math.round(region.getZ(v) * 20)},${Math.round(region.getW(v) * 20)}`;
    const first = keys.get(key);
    if (first === undefined) {
      keys.set(key, v);
      weld[v] = v;
    } else weld[v] = first;
  }
  const twins = new Map<number, number[]>();
  for (let v = 0; v < count; v += 1) {
    const list = twins.get(weld[v]);
    if (list) list.push(v);
    else twins.set(weld[v], [v]);
  }
  // What else should survive, weighted: the normals (the shading), the
  // colours and the paint regions (their edges)
  const extra: [string, number, number][] = [
    ['normal', 3, 0.3],
    ['color', 3, 0.5],
    ['region', 4, 0.8],
  ];
  const present = extra.filter(([name]) => geometry.getAttribute(name));
  const stride = present.reduce((sum, [, size]) => sum + size, 0);
  const attributes = new Float32Array(Math.max(1, count * stride));
  const weights: number[] = [];
  for (const [, size, weight] of present)
    for (let i = 0; i < size; i += 1) weights.push(weight);
  for (let v = 0; v < count; v += 1) {
    let at = v * stride;
    for (const [name, size] of present) {
      const a = geometry.getAttribute(name);
      for (let i = 0; i < size; i += 1) attributes[at++] = a.getComponent(v, i);
    }
  }
  const indices = new Uint32Array(corners);
  for (let i = 0; i < corners; i += 1)
    indices[i] = weld[index ? index.getX(i) : i];
  const [simplified] = stride
    ? MeshoptSimplifier.simplifyWithAttributes(
        indices,
        positions,
        3,
        attributes,
        stride,
        weights,
        null,
        triangles * 3,
        error,
        ['LockBorder'],
      )
    : MeshoptSimplifier.simplify(indices, positions, 3, triangles * 3, error, [
        'LockBorder',
      ]);
  let reduced = simplified;
  if (sloppy && reduced.length / 3 > triangles * 1.5) {
    const [merged] = MeshoptSimplifier.simplifySloppy(
      reduced,
      positions,
      3,
      null,
      triangles * 3,
      error * 2,
    );
    if (merged.length >= 3) reduced = merged;
  }
  // Each corner back onto the twin whose normal best fits its triangle:
  // the sharp edges and the seams stay as they were
  const normal = geometry.getAttribute('normal');
  const kept = new Uint32Array(reduced.length);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let t = 0; t < reduced.length; t += 3) {
    a.fromBufferAttribute(position, reduced[t]);
    b.fromBufferAttribute(position, reduced[t + 1]);
    c.fromBufferAttribute(position, reduced[t + 2]);
    const face = b.sub(a).cross(c.sub(a)).normalize();
    for (let k = 0; k < 3; k += 1) {
      const options = twins.get(reduced[t + k]) ?? [reduced[t + k]];
      let best = options[0];
      if (normal && options.length > 1) {
        let fit = -Infinity;
        for (const v of options) {
          const d =
            normal.getX(v) * face.x +
            normal.getY(v) * face.y +
            normal.getZ(v) * face.z;
          if (d > fit) {
            fit = d;
            best = v;
          }
        }
      }
      kept[t + k] = best;
    }
  }
  // Only the vertices still used, every attribute carried over
  const remap = new Int32Array(count).fill(-1);
  const order: number[] = [];
  for (const v of kept)
    if (remap[v] < 0) {
      remap[v] = order.length;
      order.push(v);
    }
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(geometry.attributes)) {
    const attribute = geometry.getAttribute(name) as THREE.BufferAttribute;
    const size = attribute.itemSize;
    const Typed = attribute.array.constructor as new (
      n: number,
    ) => THREE.TypedArray;
    const data = new Typed(order.length * size);
    for (let i = 0; i < order.length; i += 1)
      for (let k = 0; k < size; k += 1)
        // (As stored: a compact attribute read by its value would be cut to 0)
        data[i * size + k] = attribute.array[order[i] * size + k];
    out.setAttribute(
      name,
      new THREE.BufferAttribute(data, size, attribute.normalized),
    );
  }
  const reindexed = new Uint32Array(kept.length);
  for (let i = 0; i < kept.length; i += 1) reindexed[i] = remap[kept[i]];
  out.setIndex(new THREE.BufferAttribute(reindexed, 1));
  out.computeBoundingSphere();
  return out;
}
