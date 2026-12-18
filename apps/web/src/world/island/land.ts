import { fbm, noise2d, rng, smoothstep } from '../scene/random';
import type { Ground } from './ground';
import { ISLAND_HALF_SIZE } from './relief';
import type { Stream } from './streams';

/**
 * What the island's land is used for, the way a land survey would map it.
 *
 * Two layers. Natural cover first, from what decides it on a real
 * Mediterranean island: altitude, the sun a slope gets, water (hollows,
 * streams, the lake's shore), the sea's wind on the coast. Oak woods in
 * the damp valleys, garrigue on the dry south faces, pines on the
 * mountains' north flanks, alpine grass up high, scree under the cliffs,
 * dunes and umbrella pines behind the beaches.
 *
 * Over it, the farmland, in parcels: a cadastre of fields about 80 m
 * across, each with one crop chosen for its ground (vines and olives on
 * the sunny slopes, wheat and lavender on the plateaus, meadows by the
 * streams, orchards round the villages). The parcels are a Voronoi
 * diagram on an integer hash that the terrain shader computes exactly as
 * this file does: the hedge a tree is planted along is the hedge the
 * ground is painted with.
 */

/** Side of a parcel's cell, m */
export const PARCEL = 80;
/** Cells per side of the island's square */
export const PARCEL_GRID = Math.ceil((2 * ISLAND_HALF_SIZE) / PARCEL);
const OFFSET = PARCEL_GRID / 2;

export const CROP = {
  none: 0,
  vines: 1,
  olives: 2,
  wheat: 3,
  lavender: 4,
  pasture: 5,
  orchard: 6,
  stubble: 7,
  sunflowers: 8,
} as const;
export type Crop = (typeof CROP)[keyof typeof CROP];

/** How a parcel's border is marked where the ground can see it */
export const BORDER = { grass: 0, hedge: 1, wall: 2 } as const;
export type Border = (typeof BORDER)[keyof typeof BORDER];

/**
 * The parcels' hash: 32-bit integer arithmetic, so JavaScript and GLSL
 * agree to the bit. Two numbers in [0, 1] per cell.
 */
export function parcelHash(i: number, j: number): [number, number] {
  let h =
    Math.imul((i + 4096) >>> 0, 0x8da6b343) ^
    Math.imul((j + 4096) >>> 0, 0xd8163841);
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  h ^= h >>> 15;
  h >>>= 0;
  return [(h & 0xffff) / 65535, (h >>> 16) / 65535];
}

/** Where cell (i, j)'s parcel is centred, m */
export function parcelSeed(i: number, j: number): [number, number] {
  const [a, b] = parcelHash(i, j);
  return [(i + 0.1 + 0.8 * a) * PARCEL, (j + 0.1 + 0.8 * b) * PARCEL];
}

/** The parcel a point is in, without its border distance: nine hashes */
export function nearestParcel(x: number, z: number): { i: number; j: number } {
  const ci = Math.floor(x / PARCEL);
  const cj = Math.floor(z / PARCEL);
  let best = Infinity;
  let bi = ci;
  let bj = cj;
  for (let dj = -1; dj <= 1; dj += 1)
    for (let di = -1; di <= 1; di += 1) {
      const [sx, sz] = parcelSeed(ci + di, cj + dj);
      const d = (sx - x) ** 2 + (sz - z) ** 2;
      if (d < best) {
        best = d;
        bi = ci + di;
        bj = cj + dj;
      }
    }
  return { i: bi, j: bj };
}

/** The parcel a point is in, and how far it is from the parcel's border, m */
export function parcelAt(
  x: number,
  z: number,
): { i: number; j: number; edge: number } {
  const { i: bi, j: bj } = nearestParcel(x, z);
  // The exact distance to the border: to every bisector with a neighbour
  const [ox, oz] = parcelSeed(bi, bj);
  let edge = Infinity;
  for (let dj = -2; dj <= 2; dj += 1)
    for (let di = -2; di <= 2; di += 1) {
      if (!di && !dj) continue;
      const [nx, nz] = parcelSeed(bi + di, bj + dj);
      const mx = (ox + nx) / 2;
      const mz = (oz + nz) / 2;
      const ex = nx - ox;
      const ez = nz - oz;
      const length = Math.hypot(ex, ez);
      edge = Math.min(edge, ((mx - x) * ex + (mz - z) * ez) / length);
    }
  return { i: bi, j: bj, edge };
}

/**
 * The same, for the terrain's shader: `islandParcel(p)` returns the cell
 * and the distance to the border. Kept next to the JavaScript so the two
 * cannot drift apart.
 */
export const PARCEL_GLSL = /* glsl */ `
vec2 islandParcelHash(ivec2 c) {
  uint h = uint(c.x + 4096) * 0x8da6b343u ^ uint(c.y + 4096) * 0xd8163841u;
  h = (h ^ (h >> 13u)) * 0x5bd1e995u;
  h ^= h >> 15u;
  return vec2(float(h & 0xffffu), float(h >> 16u)) / 65535.0;
}
vec2 islandParcelSeed(ivec2 c) {
  return (vec2(c) + 0.1 + 0.8 * islandParcelHash(c)) * ${PARCEL.toFixed(1)};
}
vec3 islandParcel(vec2 p) {
  ivec2 cell = ivec2(floor(p / ${PARCEL.toFixed(1)}));
  float best = 1e20;
  ivec2 id = cell;
  for (int j = -1; j <= 1; j++)
    for (int i = -1; i <= 1; i++) {
      ivec2 c = cell + ivec2(i, j);
      vec2 s = islandParcelSeed(c);
      float d = dot(s - p, s - p);
      if (d < best) { best = d; id = c; }
    }
  vec2 o = islandParcelSeed(id);
  float edge = 1e20;
  for (int j = -2; j <= 2; j++)
    for (int i = -2; i <= 2; i++) {
      if (i == 0 && j == 0) continue;
      vec2 n = islandParcelSeed(id + ivec2(i, j));
      vec2 e = n - o;
      edge = min(edge, dot((o + n) * 0.5 - p, e) / length(e));
    }
  return vec3(vec2(id), edge);
}
`;

/** A village, as the land sees it: gardens round it, no fields inside */
export interface Settlement {
  x: number;
  z: number;
  radius: number;
}

/** What grows wild at a point */
export interface Cover {
  /** 0 open ground to 1 closed wood */
  wood: number;
  /** Which trees the wood is made of */
  trees: 'oak' | 'pine' | 'fir' | 'parasol';
  /** Dry scrub: rosemary, cistus, lentisk, 0 to 1 */
  scrub: number;
  /** Open rock and scree, 0 to 1 */
  rock: number;
  /** Alpine grassland, 0 to 1 */
  alpine: number;
  /** Sand of beaches and dunes, 0 to 1 */
  sand: number;
  /** Damp ground, 0 to 1: hollows, stream banks, the lake shore */
  moisture: number;
  /** m to the nearest stream, up to STREAM_FIELD_MAX */
  stream: number;
}

/** The stream-distance field reaches this far, m */
const STREAM_FIELD_MAX = 300;
const STREAM_FIELD_CELL = 40;

/**
 * What a land measures of its ground once, and takes a while to: plain
 * arrays, so a land measured off the page can be made again on it at no
 * cost (see island-data.ts)
 */
export interface LandMeasures {
  crops: Uint8Array;
  angles: Float32Array;
  borders: Uint8Array;
  streamField: Float32Array;
  terrain: {
    slope: Float32Array;
    sun: Float32Array;
    hollow: Float32Array;
    openness: Float32Array;
  };
}

export class Land {
  /** Each parcel's crop, by cell (i + OFFSET, j + OFFSET) */
  readonly crops: Uint8Array;
  /** Each parcel's row direction, rad: along the contours on a slope */
  readonly angles: Float32Array;
  /** Each parcel's border */
  readonly borders: Uint8Array;
  private readonly woods: (x: number, y: number) => number;
  private readonly patches: (x: number, y: number) => number;
  private readonly flowerNoise: (x: number, y: number) => number;
  private readonly streamField: Float32Array;
  private readonly fieldSize: number;
  /** Slope, sun and hollowness on the relief's own grid, sampled bilinearly */
  private readonly terrain: {
    slope: Float32Array;
    sun: Float32Array;
    hollow: Float32Array;
    openness: Float32Array;
  };

  constructor(
    readonly ground: Ground,
    streams: Stream[],
    readonly settlements: Settlement[],
    readonly lake: { at: [number, number]; radius: number; level: number },
    seed: number,
    /** Open ground kept clear of woods: the cols' summits, the cape */
    readonly clearings: Settlement[] = [],
    /** Measured before, of this very ground: nothing is measured again */
    measured?: LandMeasures,
  ) {
    this.woods = noise2d(seed + 11);
    this.flowerNoise = noise2d(seed + 12);
    this.patches = noise2d(seed + 13);
    this.fieldSize = Math.ceil((2 * ISLAND_HALF_SIZE) / STREAM_FIELD_CELL) + 1;
    this.crops = measured?.crops ?? new Uint8Array(PARCEL_GRID * PARCEL_GRID);
    this.angles =
      measured?.angles ?? new Float32Array(PARCEL_GRID * PARCEL_GRID);
    this.borders =
      measured?.borders ?? new Uint8Array(PARCEL_GRID * PARCEL_GRID);
    this.streamField = measured?.streamField ?? this.measureStreams(streams);
    this.terrain = measured?.terrain ?? this.measureTerrain();
    if (!measured) this.survey(seed);
  }

  /** What was measured, to make this land again elsewhere */
  measures(): LandMeasures {
    return {
      crops: this.crops,
      angles: this.angles,
      borders: this.borders,
      streamField: this.streamField,
      terrain: this.terrain,
    };
  }

  /** The relief's slope, sunniness and hollows, once per grid point */
  private measureTerrain() {
    const { size, cell, heights } = this.ground.relief;
    const slope = new Float32Array(size * size);
    const sun = new Float32Array(size * size);
    const hollow = new Float32Array(size * size);
    const at = (i: number, j: number) =>
      heights[
        Math.min(size - 1, Math.max(0, j)) * size +
          Math.min(size - 1, Math.max(0, i))
      ];
    for (let j = 0; j < size; j += 1)
      for (let i = 0; i < size; i += 1) {
        const k = j * size + i;
        const dx = (at(i + 1, j) - at(i - 1, j)) / (2 * cell);
        const dz = (at(i, j + 1) - at(i, j - 1)) / (2 * cell);
        slope[k] = Math.hypot(dx, dz);
        // +z is south on the island's map: rising to the north faces south
        sun[k] = Math.min(1, Math.max(0, -dz * 4));
        hollow[k] =
          (at(i + 2, j) + at(i - 2, j) + at(i, j + 2) + at(i, j - 2)) / 4 -
          heights[k];
      }
    // How much sky a point sees: the horizon's height in eight directions,
    // out to 200 m. Valley floors and the feet of cliffs see less
    const openness = new Float32Array(size * size);
    const reaches = [2, 4, 7, 10];
    for (let j = 0; j < size; j += 1)
      for (let i = 0; i < size; i += 1) {
        const k = j * size + i;
        const h = heights[k];
        let sky = 0;
        for (let a = 0; a < 8; a += 1) {
          const dx = Math.round(Math.cos((a * Math.PI) / 4) * 100) / 100;
          const dz = Math.round(Math.sin((a * Math.PI) / 4) * 100) / 100;
          let horizon = 0;
          for (const r of reaches) {
            const rise =
              (at(Math.round(i + dx * r), Math.round(j + dz * r)) - h) /
              (r * cell);
            horizon = Math.max(horizon, rise);
          }
          sky += 1 - Math.sin(Math.atan(horizon));
        }
        openness[k] = sky / 8;
      }
    return { slope, sun, hollow, openness };
  }

  /** How much of the sky a point sees, 0 to 1 */
  openness(x: number, z: number) {
    return this.sample(this.terrain.openness, x, z);
  }

  /** A terrain field at a point, bilinear */
  private sample(field: Float32Array, x: number, z: number) {
    const { size, cell, origin } = this.ground.relief;
    const fx = Math.min(size - 1.001, Math.max(0, (x - origin) / cell));
    const fz = Math.min(size - 1.001, Math.max(0, (z - origin) / cell));
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const k = j * size + i;
    return (
      field[k] * (1 - u) * (1 - v) +
      field[k + 1] * u * (1 - v) +
      field[k + size] * (1 - u) * v +
      field[k + size + 1] * u * v
    );
  }

  /** Slope of the relief, rise over run, from the grid */
  slope(x: number, z: number) {
    return this.sample(this.terrain.slope, x, z);
  }

  /** Distance to the nearest stream on a coarse grid, for moisture */
  private measureStreams(streams: Stream[]) {
    const n = this.fieldSize;
    const field = new Float32Array(n * n).fill(STREAM_FIELD_MAX);
    const reach = Math.ceil(STREAM_FIELD_MAX / STREAM_FIELD_CELL);
    for (const stream of streams)
      for (let k = 0; k < stream.xs.length; k += 3) {
        const ci = Math.round(
          (stream.xs[k] + ISLAND_HALF_SIZE) / STREAM_FIELD_CELL,
        );
        const cj = Math.round(
          (stream.zs[k] + ISLAND_HALF_SIZE) / STREAM_FIELD_CELL,
        );
        for (let j = cj - reach; j <= cj + reach; j += 1)
          for (let i = ci - reach; i <= ci + reach; i += 1) {
            if (i < 0 || j < 0 || i >= n || j >= n) continue;
            const d = Math.hypot(
              i * STREAM_FIELD_CELL - ISLAND_HALF_SIZE - stream.xs[k],
              j * STREAM_FIELD_CELL - ISLAND_HALF_SIZE - stream.zs[k],
            );
            if (d < field[j * n + i]) field[j * n + i] = d;
          }
      }
    return field;
  }

  /** m to the nearest stream, bilinear on the coarse field */
  streamDistance(x: number, z: number) {
    const n = this.fieldSize;
    const fx = Math.min(
      n - 1.001,
      Math.max(0, (x + ISLAND_HALF_SIZE) / STREAM_FIELD_CELL),
    );
    const fz = Math.min(
      n - 1.001,
      Math.max(0, (z + ISLAND_HALF_SIZE) / STREAM_FIELD_CELL),
    );
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const f = this.streamField;
    return (
      f[j * n + i] * (1 - u) * (1 - v) +
      f[j * n + i + 1] * u * (1 - v) +
      f[(j + 1) * n + i] * (1 - u) * v +
      f[(j + 1) * n + i + 1] * u * v
    );
  }

  /** How sunny a slope is: 1 facing south, 0 flat or facing north */
  sunward(x: number, z: number) {
    return this.sample(this.terrain.sun, x, z);
  }

  /** How far a point sits below its surroundings, m: positive in hollows */
  hollow(x: number, z: number) {
    return this.sample(this.terrain.hollow, x, z);
  }

  /** The village a point is in, as a fraction of its radius (1 and beyond: outside) */
  villageReach(x: number, z: number) {
    let reach = Infinity;
    for (const s of this.settlements)
      reach = Math.min(reach, Math.hypot(x - s.x, z - s.z) / s.radius);
    return reach;
  }

  /** What grows wild here; h and slope may be passed when already known */
  cover(
    x: number,
    z: number,
    h = this.ground.height(x, z),
    slope = this.slope(x, z),
  ): Cover {
    const g = this.ground;
    const inland = g.macro(x, z);
    const stream = this.streamDistance(x, z);
    const lakeShore =
      Math.hypot(x - this.lake.at[0], z - this.lake.at[1]) -
      this.lake.radius * 1.15;
    const hollow = this.hollow(x, z);
    const sun = this.sunward(x, z);
    const moisture = Math.min(
      1,
      smoothstep(0, 7, hollow) * 0.55 +
        (1 - smoothstep(15, 140, stream)) * 0.7 +
        (1 - smoothstep(0, 160, lakeShore)) * 0.6 +
        (1 - sun) * 0.25,
    );
    // Woods come in masses, as on a real hillside
    const masses = fbm(this.woods, x / 700, z / 700, 4);
    const altitude = 1 - smoothstep(720, 880, h);
    const steep = smoothstep(0.55, 0.85, slope);
    // Damp valleys and north flanks wooded; dry south faces left to scrub
    // Lowland slopes too steep to plough are left to the woods, as in
    // Provence: the hills wear oak and pine, the bottoms are farmed
    const hillside =
      smoothstep(0.1, 0.32, slope) * (1 - smoothstep(260, 420, h));
    const wooded =
      smoothstep(
        0.02,
        0.26,
        masses + moisture * 0.2 - sun * 0.12 + hillside * 0.22,
      ) *
      altitude *
      (1 - steep * 0.8);
    // The mountains: pine forest on the flanks, thinning to the alpine
    const mountain = smoothstep(260, 420, h);
    const flank =
      mountain *
      smoothstep(-0.25, 0.1, masses + (1 - sun) * 0.3) *
      altitude *
      (1 - steep);
    // The cols' summits and the cape are open grass, the woods held back
    let open = 1;
    for (const c of this.clearings)
      open = Math.min(
        open,
        smoothstep(
          c.radius * 0.6,
          c.radius * 1.4,
          Math.hypot(x - c.x, z - c.z),
        ),
      );
    const wood = Math.min(1, Math.max(wooded, flank * 0.9)) * open;
    const coast = 1 - smoothstep(20, 70, h);
    const trees: Cover['trees'] =
      coast > 0.5 && inland > 2
        ? 'parasol'
        : h > 330 + masses * 120
          ? 'fir'
          : h > 200 && sun < 0.4
            ? 'pine'
            : 'oak';
    const scrub =
      (1 - wood) *
      smoothstep(0.04, 0.3, slope + sun * 0.3 - moisture * 0.3 + 0.04) *
      (1 - smoothstep(600, 760, h));
    const rock = Math.max(steep, smoothstep(780, 950, h) * 0.8);
    const alpine =
      Math.max(smoothstep(560, 760, h), (1 - open) * smoothstep(250, 400, h)) *
      (1 - wood);
    const sand = 1 - smoothstep(1.5, 5, h);
    return { wood, trees, scrub, rock, alpine, sand, moisture, stream };
  }

  /**
   * Where lone trees gather into copses and groves in open meadows, 0 to 1:
   * the countryside is never an even lawn
   */
  groves(x: number, z: number) {
    return smoothstep(
      0.04,
      0.36,
      fbm(this.woods, x / 170 + 31.7, z / 170 - 12.3, 3),
    );
  }

  /** Where flowers gather in the meadows, 0 to 1 */
  flowers(x: number, z: number) {
    return smoothstep(0.25, 0.5, fbm(this.flowerNoise, x / 120, z / 120, 2));
  }

  /** Under the lake's water: nothing is farmed, grows or grazes there */
  underLake(x: number, z: number, h = this.ground.macro(x, z)): boolean {
    return (
      h < this.lake.level + 0.5 &&
      Math.hypot(x - this.lake.at[0], z - this.lake.at[1]) <
        this.lake.radius * 1.7
    );
  }

  /** A parcel's crop, by cell */
  cropOf(i: number, j: number): Crop {
    const ci = i + OFFSET;
    const cj = j + OFFSET;
    if (ci < 0 || cj < 0 || ci >= PARCEL_GRID || cj >= PARCEL_GRID)
      return CROP.none;
    return this.crops[cj * PARCEL_GRID + ci] as Crop;
  }

  angleOf(i: number, j: number) {
    return this.angles[(j + OFFSET) * PARCEL_GRID + i + OFFSET] ?? 0;
  }

  borderOf(i: number, j: number): Border {
    return (this.borders[(j + OFFSET) * PARCEL_GRID + i + OFFSET] ??
      0) as Border;
  }

  /**
   * The crop growing at a point: its parcel's, but not on a road's verge,
   * a stream's banks or the parcel's own border strip. Road distance and
   * stream may be passed when already known.
   */
  cropAt(
    x: number,
    z: number,
    road = this.ground.roadDistance(x, z),
    stream = this.ground.nearestStream(x, z),
  ): { crop: Crop; edge: number; i: number; j: number } {
    const near = nearestParcel(x, z);
    const crop = this.cropOf(near.i, near.j);
    // Wild land: the border only matters to farmland, skip measuring it
    if (crop === CROP.none) return { crop, edge: Infinity, ...near };
    const parcel = parcelAt(x, z);
    if (
      parcel.edge < 1.5 ||
      road < 6.5 ||
      this.underLake(x, z) ||
      (stream && stream.distance < stream.width / 2 + 7)
    )
      return { crop: CROP.none, ...parcel };
    return { crop, ...parcel };
  }

  /** Farmland, near a road and on workable ground: each parcel's crop */
  private survey(seed: number) {
    const random = rng(seed + 61);
    const g = this.ground;
    for (let cj = 0; cj < PARCEL_GRID; cj += 1)
      for (let ci = 0; ci < PARCEL_GRID; ci += 1) {
        const i = ci - OFFSET;
        const j = cj - OFFSET;
        const [x, z] = parcelSeed(i, j);
        const index = cj * PARCEL_GRID + ci;
        const roll = random();
        const pick = random();
        this.angles[index] = random() * Math.PI;
        this.borders[index] = BORDER.grass;
        const h = g.macro(x, z);
        if (h < 4 || h > 300 || this.underLake(x, z, h)) continue;
        const slope = this.slope(x, z);
        if (slope > 0.24) continue;
        const village = this.villageReach(x, z);
        if (village < 0.75) continue;
        // The cols' summits and the cape stay open grass
        if (
          this.clearings.some(
            (c) => Math.hypot(x - c.x, z - c.z) < c.radius * 1.3,
          )
        )
          continue;
        const cover = this.cover(x, z, h, slope);
        if (cover.sand > 0.2) continue;
        // Farmed land keeps to a few hundred metres of a road, in patches
        const reach = this.roadReach(x, z);
        const patchy = fbm(this.patches, x / 900, z / 900, 3);
        // Farming areas come in blocks: a smooth field, a few fallow holes
        const want =
          (1 - smoothstep(420, 950, reach)) *
            smoothstep(-0.35, -0.05, patchy) *
            (1 - smoothstep(0.5, 0.75, cover.wood)) +
          (village < 1.8 ? 0.6 : 0);
        if (want < 0.5 || roll < 0.08) continue;
        const sun = this.sunward(x, z);
        // Rows across the slope, along the contours, as terraces are
        if (slope > 0.05) {
          const e = 20;
          const gx = g.macro(x + e, z) - g.macro(x - e, z);
          const gz = g.macro(x, z + e) - g.macro(x, z - e);
          this.angles[index] = Math.atan2(gx, -gz);
        }
        let crop: Crop;
        if (village < 1.8) crop = pick < 0.6 ? CROP.orchard : CROP.olives;
        else if (slope > 0.09)
          crop =
            sun > 0.35 && h < 260
              ? pick < 0.6
                ? CROP.vines
                : CROP.olives
              : pick < 0.6
                ? CROP.olives
                : CROP.pasture;
        else if (cover.moisture > 0.55)
          crop = pick < 0.7 ? CROP.pasture : CROP.orchard;
        else if (h > 120)
          crop =
            pick < 0.35
              ? CROP.lavender
              : pick < 0.65
                ? CROP.wheat
                : pick < 0.8
                  ? CROP.stubble
                  : CROP.pasture;
        else
          crop =
            pick < 0.3
              ? CROP.wheat
              : pick < 0.5
                ? CROP.vines
                : pick < 0.62
                  ? CROP.sunflowers
                  : pick < 0.75
                    ? CROP.stubble
                    : pick < 0.88
                      ? CROP.pasture
                      : CROP.lavender;
        // Tree crops only where their trees are planted in 3D (see
        // scatterFarmland): painted crowns read as dots from afar
        if ((crop === CROP.orchard || crop === CROP.olives) && reach > 220)
          crop =
            slope > 0.09
              ? sun > 0.35 && h < 260
                ? CROP.vines
                : CROP.pasture
              : [CROP.wheat, CROP.stubble, CROP.sunflowers, CROP.pasture][
                  Math.floor(pick * 4)
                ];
        this.crops[index] = crop;
        // Dry-stone walls on slopes and round olives and vines, hedges
        // in the damp lowlands, a grass strip elsewhere
        this.borders[index] =
          slope > 0.07 || crop === CROP.olives
            ? BORDER.wall
            : cover.moisture > 0.35 || crop === CROP.pasture
              ? BORDER.hedge
              : random() < 0.5
                ? BORDER.hedge
                : BORDER.grass;
      }
  }

  /** Roughly how far a point is from a road, m: by sampling around it */
  roadReach(x: number, z: number) {
    const g = this.ground;
    // roadDistance tops out at the road bed's reach (13.8 m): under 12 is near
    if (g.roadDistance(x, z) < 12) return 0;
    for (const r of [60, 140, 260, 420, 650, 900]) {
      for (let a = 0; a < 8; a += 1) {
        const angle = (a / 8) * Math.PI * 2;
        if (
          g.roadDistance(x + Math.cos(angle) * r, z + Math.sin(angle) * r) < 12
        )
          return r;
      }
    }
    return 1000;
  }

  /**
   * The parcels for the terrain's shader, one texel a cell: crop, row
   * angle, border kind.
   */
  parcelTexture(): Uint8Array {
    const data = new Uint8Array(PARCEL_GRID * PARCEL_GRID * 4);
    for (let k = 0; k < PARCEL_GRID * PARCEL_GRID; k += 1) {
      data[k * 4] = this.crops[k];
      data[k * 4 + 1] = Math.round(
        ((((this.angles[k] % Math.PI) + Math.PI) % Math.PI) / Math.PI) * 255,
      );
      data[k * 4 + 2] = this.borders[k];
      data[k * 4 + 3] = 255;
    }
    return data;
  }
}

/** The texel of cell (i, j) in parcelTexture */
export const PARCEL_TEXEL_OFFSET = OFFSET;

/**
 * A parcel's shape: the Voronoi cell of its seed, as a convex polygon whose
 * every side remembers the neighbour across it. Rows, grids and borders are
 * laid out in it.
 */
export class ParcelShape {
  readonly seed: [number, number];
  /** Corners, in order, and for each side (corner k to k+1) the neighbour across it */
  readonly corners: [number, number][];
  readonly across: [number, number][];
  private readonly neighbours: [number, number, number, number][] = [];

  constructor(
    readonly i: number,
    readonly j: number,
  ) {
    this.seed = parcelSeed(i, j);
    const [ox, oz] = this.seed;
    for (let dj = -2; dj <= 2; dj += 1)
      for (let di = -2; di <= 2; di += 1)
        if (di || dj) {
          const [nx, nz] = parcelSeed(i + di, j + dj);
          this.neighbours.push([nx, nz, i + di, j + dj]);
        }
    // A big square, clipped by the bisector with each neighbour
    let polygon: { p: [number, number]; side: [number, number] }[] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([sx, sz]) => ({
      p: [ox + sx * PARCEL * 2.5, oz + sz * PARCEL * 2.5],
      side: [Infinity, Infinity],
    }));
    for (const [nx, nz, ni, nj] of this.neighbours) {
      const mx = (ox + nx) / 2;
      const mz = (oz + nz) / 2;
      const ex = nx - ox;
      const ez = nz - oz;
      // Inside: on the seed's side of the bisector
      const inside = (q: [number, number]) =>
        (q[0] - mx) * ex + (q[1] - mz) * ez <= 0;
      const clipped: typeof polygon = [];
      for (let k = 0; k < polygon.length; k += 1) {
        const a = polygon[k];
        const b = polygon[(k + 1) % polygon.length];
        const ina = inside(a.p);
        const inb = inside(b.p);
        if (ina) clipped.push(a);
        if (ina !== inb) {
          const da = (a.p[0] - mx) * ex + (a.p[1] - mz) * ez;
          const db = (b.p[0] - mx) * ex + (b.p[1] - mz) * ez;
          const t = da / (da - db);
          clipped.push({
            p: [a.p[0] + (b.p[0] - a.p[0]) * t, a.p[1] + (b.p[1] - a.p[1]) * t],
            // The new corner starts the side along this bisector when leaving
            side: ina ? [ni, nj] : a.side,
          });
        }
      }
      polygon = clipped;
    }
    this.corners = polygon.map((c) => c.p);
    this.across = polygon.map((c) => c.side);
  }

  /** m from the point to the parcel's border: negative outside */
  edge(x: number, z: number) {
    const [ox, oz] = this.seed;
    let edge = Infinity;
    for (const [nx, nz] of this.neighbours) {
      const ex = nx - ox;
      const ez = nz - oz;
      edge = Math.min(
        edge,
        (((ox + nx) / 2 - x) * ex + ((oz + nz) / 2 - z) * ez) /
          Math.hypot(ex, ez),
      );
    }
    return edge;
  }

  /** The parcel's bounding radius around its seed, m */
  radius() {
    let r = 0;
    for (const [x, z] of this.corners)
      r = Math.max(r, Math.hypot(x - this.seed[0], z - this.seed[1]));
    return r;
  }
}
