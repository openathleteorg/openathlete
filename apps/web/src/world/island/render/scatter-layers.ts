import * as THREE from 'three';

import { MORPH, morphAt } from '../ground';
import type { Placement } from '../scatter';
import type { ModelPart, NatureSet } from './kit';
import { type FadeRange, fadedMaterial, lodReach } from './lod-fade';

/** One distance band: which detail to draw up to how far */
export interface Band {
  detail: 'near' | 'mid' | 'far';
  /** m from the camera, on the ground plane */
  until: number;
  castShadow: boolean;
}

/**
 * Trees and rocks: full models close by (casting shadows inside the sun's
 * shadow box), full models without shadows further, rough crowns far away
 * where the haze softens them.
 */
export const SCENERY_BANDS: Band[] = [
  { detail: 'near', until: 120, castShadow: true },
  { detail: 'mid', until: 340, castShadow: false },
  { detail: 'far', until: 2400, castShadow: false },
];

/**
 * Bushes, shrubs and stones: a few metres across, less than a pixel past a
 * kilometre, where the haze has the hillsides anyway
 */
export const UNDERGROWTH_BANDS: Band[] = [
  { detail: 'near', until: 100, castShadow: true },
  { detail: 'mid', until: 280, castShadow: false },
  { detail: 'far', until: 1100, castShadow: false },
];

/**
 * Olive groves and orchards: their own bands, as there are tens of
 * thousands; past the last band the terrain's shader paints their crowns.
 */
export const ORCHARD_BANDS: Band[] = [
  { detail: 'near', until: 100, castShadow: true },
  { detail: 'mid', until: 420, castShadow: false },
  { detail: 'far', until: 1300, castShadow: false },
];

/** Vines, lavender and hedges: close by only, the shader's rows beyond */
export const ROW_BANDS: Band[] = [
  { detail: 'near', until: 75, castShadow: true },
  { detail: 'mid', until: 260, castShadow: false },
];

/** Animals and people: close by, where they can be seen moving */
export const LIFE_BANDS: Band[] = [
  { detail: 'near', until: 70, castShadow: true },
  { detail: 'mid', until: 320, castShadow: false },
];

/**
 * People: the detailed figures close by (a third of a rider's triangles,
 * see fans.ts), the simple ones from 30 m, where a face is a few pixels
 */
export const PEOPLE_BANDS: Band[] = [
  { detail: 'near', until: 30, castShadow: true },
  { detail: 'mid', until: 320, castShadow: false },
];

/** Street furniture and the like: seen from the road, gone in the distance */
export const PROP_BANDS: Band[] = [
  { detail: 'near', until: 110, castShadow: true },
  { detail: 'mid', until: 500, castShadow: false },
];

/** Houses: full detail through the villages, simple blocks beyond */
export const HOUSE_BANDS: Band[] = [
  { detail: 'near', until: 160, castShadow: true },
  { detail: 'mid', until: 420, castShadow: true },
  { detail: 'far', until: 6000, castShadow: false },
];

/** How wide a hand-over between two levels is, m: wider further out */
const fadeWidth = (at: number) => Math.max(14, at * 0.14);

/** Each band's fade: in from the previous band, out into the next or to nothing */
export function bandFades(bands: Band[]): FadeRange[] {
  return bands.map((band, b) => {
    const previous = b > 0 ? bands[b - 1].until : 0;
    const w0 = fadeWidth(previous);
    const w1 = fadeWidth(band.until);
    return {
      inStart: b > 0 ? previous - w0 / 2 : 0,
      inEnd: b > 0 ? previous + w0 / 2 : 0,
      // The last band dissolves to nothing over its last stretch
      outStart: b + 1 < bands.length ? band.until - w1 / 2 : band.until - w1,
      outEnd: b + 1 < bands.length ? band.until + w1 / 2 : band.until,
    };
  });
}

/**
 * Bands are sorted from the rider, the fades measured from the camera a
 * few metres behind: instances are kept this much past their band's ends
 */
const MARGIN = 22;

/** Shadow casters that fade as their model does */
const depthFor = (range: FadeRange) => fadedMaterial(depthBase, range);
const depthBase = new THREE.MeshDepthMaterial({
  depthPacking: THREE.RGBADepthPacking,
});

/** Instances sorted per frame at most, all layers' passes each */
const INSTANCES_PER_FRAME = 6000;

/** Re-sort the instances after the camera moved this far, m */
const RESORT_AFTER = 8;
/** ... or turned this much (its cosine: 8°) */
const RESORT_TURN = Math.cos(0.14);
/** A jump, to another road or straight round: all sorted at once */
const JUMP_M = 60;
const JUMP_TURN = Math.cos(0.4);

/** What the camera sees, on the ground plane */
export interface Sight {
  x: number;
  z: number;
  /** Where it looks, unit */
  dx: number;
  dz: number;
  /** Half its opening, rad; π for all round */
  half: number;
}

/** Kept on each side of the view, rad: what it turns before the next sort */
const SIGHT_MARGIN = 0.44;
/** Kept all round this close, m: crowns reach into the view from beside it */
const BESIDE = 45;
/** Kept all round this close where they cast shadows, m: behind the camera,
 * they still shade the road ahead (the sun's box, to its corner) */
const SHADING = 250;

/** Whether the camera may see what stands at (x, z) before the next sort */
export function inSight(sight: Sight, x: number, z: number): boolean {
  const dx = x - sight.x;
  const dz = z - sight.z;
  const d = Math.hypot(dx, dz);
  if (d < BESIDE) return true;
  const angle = Math.min(Math.PI, sight.half + SIGHT_MARGIN);
  return dx * sight.dx + dz * sight.dz >= d * Math.cos(angle);
}

interface Batch {
  meshes: THREE.InstancedMesh[];
  /** Matrices of this model's instances in this band, packed */
  matrices: Float32Array;
  count: number;
}

const matrixOf = (placement: Placement, out: THREE.Matrix4) =>
  out.compose(
    new THREE.Vector3(placement.x, placement.y, placement.z),
    new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      placement.rotation,
    ),
    new THREE.Vector3(placement.scale, placement.scale, placement.scale),
  );

/**
 * Draws a fixed set of placements with instancing: one draw per model, part
 * and band. Which band an instance belongs to is decided on the CPU when the
 * camera has moved, a few thousand distance checks, which keeps the GPU
 * free of hidden detail.
 */
export class ScatterLayer {
  readonly object = new THREE.Group();
  private readonly byModel = new Map<
    string,
    {
      placements: Placement[];
      matrices: Float32Array;
      /** How far each sits above the coarse ground, m; NaN until asked */
      drops: Float32Array;
    }
  >();
  private readonly batches = new Map<string, Batch[]>();
  private last: Sight | null = null;
  private lastReach = 1;
  private shadows = true;
  private readonly fades: FadeRange[];

  constructor(
    nature: NatureSet,
    placements: Placement[],
    private readonly bands: Band[],
    /**
     * How much lower the coarse ground is than the fine one at a point:
     * far off, instances settle by it, as the ground does
     */
    private readonly settle: ((x: number, z: number) => number) | null = null,
  ) {
    this.fades = bandFades(bands);
    const matrix = new THREE.Matrix4();
    const grouped = new Map<string, Placement[]>();
    for (const placement of placements) {
      const list = grouped.get(placement.model) ?? [];
      list.push(placement);
      grouped.set(placement.model, list);
    }
    for (const [name, list] of grouped) {
      const model = nature.get(name);
      if (!model) continue;
      const matrices = new Float32Array(list.length * 16);
      list.forEach((placement, i) =>
        matrixOf(placement, matrix).toArray(matrices, i * 16),
      );
      this.byModel.set(name, {
        placements: list,
        matrices,
        drops: new Float32Array(list.length).fill(Number.NaN),
      });
      this.batches.set(
        name,
        bands.map((band, b) => ({
          meshes: model[band.detail].map((part: ModelPart) => {
            const material = fadedMaterial(part.material, this.fades[b]);
            const mesh = new THREE.InstancedMesh(
              part.geometry,
              material,
              list.length,
            );
            mesh.count = 0;
            mesh.castShadow = band.castShadow;
            // Animated models cast the shadow of their animated shape; every
            // shadow fades with its model
            mesh.customDepthMaterial =
              (material.userData.depth as THREE.Material | undefined) ??
              depthFor(this.fades[b]);
            mesh.receiveShadow = band.detail !== 'far';
            // Instances spread over the island: the geometry's own bounds mean nothing
            mesh.frustumCulled = false;
            mesh.name = `${name}:${band.detail}`;
            this.object.add(mesh);
            return mesh;
          }),
          matrices: new Float32Array(list.length * 16),
          count: 0,
        })),
      );
    }
  }

  /** Models still to sort in the current pass, and where it is centred */
  private queue: string[] = [];
  private centre = new THREE.Vector2();

  /**
   * Sorts the instances into their bands around (x, z). The work is spread
   * over frames: a pass sorts a few thousand instances a frame, model by
   * model, so no frame stalls (a whole pass at once took 50 ms, a hitch
   * every 8 m). The bands' margins cover the few metres ridden meanwhile,
   * the sight's the few degrees turned: what is behind the camera is left
   * out, more than half of the island's trees.
   */
  update(x: number, z: number, sight: Sight) {
    const { last } = this;
    const moved = last ? Math.hypot(sight.x - last.x, sight.z - last.z) : 0;
    const turned = last ? sight.dx * last.dx + sight.dz * last.dz : 1;
    const jumped =
      !last ||
      moved > JUMP_M ||
      turned < JUMP_TURN ||
      Math.abs(sight.half - last.half) > SIGHT_MARGIN / 2;
    if (
      jumped ||
      (!this.queue.length &&
        (moved >= RESORT_AFTER ||
          turned < RESORT_TURN ||
          this.lastReach !== lodReach.value))
    ) {
      this.last = { ...sight };
      this.lastReach = lodReach.value;
      this.centre.set(x, z);
      this.queue = [...this.byModel.keys()];
    }
    let budget = jumped ? Infinity : INSTANCES_PER_FRAME;
    while (this.queue.length && budget > 0) {
      const name = this.queue.shift()!;
      budget -= this.sortModel(name, this.centre.x, this.centre.y, this.last!);
    }
  }

  /** One model's instances into its bands; returns how many it looked at */
  private sortModel(name: string, x: number, z: number, sight: Sight): number {
    const { placements, matrices, drops } = this.byModel.get(name)!;
    // Each band takes the instances over its whole range, its fades and a
    // margin included: across a hand-over an instance is in both
    const ranges = this.fades.map((fade, b) => [
      b > 0 ? Math.max(0, fade.inStart * this.lastReach - MARGIN) ** 2 : -1,
      (fade.outEnd * this.lastReach + MARGIN) ** 2,
    ]);
    const farthest = ranges[ranges.length - 1][1];
    const morphFrom = MORPH.start * MORPH.start;
    const batches = this.batches.get(name)!;
    for (const batch of batches) batch.count = 0;
    for (let i = 0; i < placements.length; i += 1) {
      const dx = placements[i].x - x;
      const dz = placements[i].z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 > farthest) continue;
      const seen = inSight(sight, placements[i].x, placements[i].z);
      const shades = this.shadows && d2 < SHADING * SHADING;
      if (!seen && !shades) continue;
      // Far off, down (or up) onto the coarse ground with the terrain
      let settle = 0;
      if (this.settle && d2 > morphFrom) {
        if (Number.isNaN(drops[i]))
          drops[i] = this.settle(placements[i].x, placements[i].z);
        settle = drops[i] * morphAt(Math.sqrt(d2));
      }
      for (let b = 0; b < ranges.length; b += 1) {
        if (d2 < ranges[b][0] || d2 > ranges[b][1]) continue;
        if (!seen && !this.bands[b].castShadow) continue;
        const batch = batches[b];
        batch.matrices.set(
          matrices.subarray(i * 16, i * 16 + 16),
          batch.count * 16,
        );
        batch.matrices[batch.count * 16 + 13] += settle;
        batch.count += 1;
      }
    }
    for (const batch of batches)
      for (const mesh of batch.meshes) {
        mesh.instanceMatrix.array.set(
          batch.matrices.subarray(0, batch.count * 16),
        );
        // Only what is drawn goes up to the GPU
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, batch.count * 16);
        mesh.instanceMatrix.needsUpdate = true;
        mesh.count = batch.count;
        // Nothing to draw: no draw call at all
        mesh.visible = batch.count > 0;
      }
    return placements.length;
  }

  setShadows(on: boolean) {
    if (this.shadows !== on) this.last = null;
    this.shadows = on;
    this.bands.forEach((band, b) => {
      for (const batches of this.batches.values())
        for (const mesh of batches[b].meshes)
          mesh.castShadow = on && band.castShadow;
    });
  }

  /** Instances drawn now, for the explorer's counters */
  drawn(): number {
    let total = 0;
    for (const batches of this.batches.values())
      for (const batch of batches) total += batch.count;
    return total;
  }
}

/** Grass reaches this far from the camera, m; it shrinks away before */
export const GRASS_RADIUS = 85;
const GRASS_FADE = 25;
/** Room for this many clumps of each model */
const GRASS_CAPACITY = 9000;

/**
 * Grass and flowers around the camera only: tiles placed on demand (and
 * remembered), shrinking to nothing at the edge so they never pop.
 */
export class GrassLayer {
  readonly object = new THREE.Group();
  private readonly meshes = new Map<string, THREE.InstancedMesh[]>();
  private readonly tiles = new Map<string, Placement[]>();
  private last = new THREE.Vector2(Infinity, Infinity);

  constructor(
    nature: NatureSet,
    models: string[],
    private readonly tile: number,
    private readonly placeTile: (tx: number, tz: number) => Placement[],
  ) {
    for (const name of models) {
      const model = nature.get(name);
      if (!model) continue;
      this.meshes.set(
        name,
        model.near.map((part) => {
          // Dissolving at the edge rather than shrinking: nothing grows
          // out of the ground as the rider comes
          const mesh = new THREE.InstancedMesh(
            part.geometry,
            fadedMaterial(part.material, {
              inStart: 0,
              inEnd: 0,
              outStart: GRASS_RADIUS - GRASS_FADE - 12,
              outEnd: GRASS_RADIUS - 12,
            }),
            GRASS_CAPACITY,
          );
          mesh.count = 0;
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;
          mesh.name = `${name}:grass`;
          this.object.add(mesh);
          return mesh;
        }),
      );
    }
  }

  update(x: number, z: number, force = false) {
    if (!force && this.last.distanceTo(new THREE.Vector2(x, z)) < 4) return;
    this.last.set(x, z);
    const counts = new Map<string, number>();
    const matrix = new THREE.Matrix4();
    const t0x = Math.floor((x - GRASS_RADIUS) / this.tile);
    const t1x = Math.floor((x + GRASS_RADIUS) / this.tile);
    const t0z = Math.floor((z - GRASS_RADIUS) / this.tile);
    const t1z = Math.floor((z + GRASS_RADIUS) / this.tile);
    const wanted = new Set<string>();
    for (let tz = t0z; tz <= t1z; tz += 1)
      for (let tx = t0x; tx <= t1x; tx += 1) {
        const key = `${tx},${tz}`;
        wanted.add(key);
        let placements = this.tiles.get(key);
        if (!placements) {
          placements = this.placeTile(tx, tz);
          this.tiles.set(key, placements);
        }
        for (const p of placements) {
          const d = Math.hypot(p.x - x, p.z - z);
          if (d > GRASS_RADIUS) continue;
          const meshes = this.meshes.get(p.model);
          if (!meshes) continue;
          const n = counts.get(p.model) ?? 0;
          if (n >= GRASS_CAPACITY) continue;
          matrixOf(p, matrix);
          for (const mesh of meshes) mesh.setMatrixAt(n, matrix);
          counts.set(p.model, n + 1);
        }
      }
    // Forget tiles far behind: memory stays flat on a long ride
    for (const key of this.tiles.keys())
      if (!wanted.has(key)) this.tiles.delete(key);
    for (const [name, meshes] of this.meshes)
      for (const mesh of meshes) {
        mesh.count = counts.get(name) ?? 0;
        mesh.visible = mesh.count > 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
  }

  drawn(): number {
    let total = 0;
    for (const meshes of this.meshes.values()) total += meshes[0]?.count ?? 0;
    return total;
  }
}
