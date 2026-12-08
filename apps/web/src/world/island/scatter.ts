import { rng, smoothstep } from '../scene/random';
import type { Ground } from './ground';
import { BORDER, CROP, type Land, PARCEL_GRID, ParcelShape } from './land';
import { KIT } from './render/kit';

/**
 * Where the island's plants and rocks stand, from the land's survey.
 * Deterministic from the seed: every rider sees the same tree at the same
 * bend.
 *
 * The wild land is sown cell by cell from its cover: closed woods with a
 * softer edge of smaller trees and bushes, garrigue scrub on the dry
 * slopes, poplars along the streams, lone trees in the meadows, scree under
 * the cliffs. The farmland is laid out parcel by parcel, as farmers plant:
 * olives and fruit trees on a grid, vines and lavender in rows along the
 * contours (the very rows the terrain's shader paints), hedges and
 * dry-stone walls on the borders. Grass, flowers and small shrubs, far too
 * many to keep, are placed tile by tile around the camera.
 */

export interface Placement {
  /** The model's name in the nature set */
  model: string;
  x: number;
  y: number;
  z: number;
  /** Turn around the vertical, rad */
  rotation: number;
  scale: number;
}

/** A dry-stone wall: its line on the ground */
export type WallLine = [number, number, number][];

/** Trees keep this far from a road's centreline, m: the verge stays open */
const TREE_ROAD_CLEARANCE = 11;

const pick = <T>(list: T[], r: number) =>
  list[Math.floor(r * list.length) % list.length];

/** A number 0 to 1 for a cell, the same every time */
const hash2 = (i: number, j: number) =>
  ((Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ 0x5bd1e995) >>> 0) /
  4294967296;

/** Turn that lays a model's x axis along (ax, az) */
const along = (ax: number, az: number) => Math.atan2(-az, ax);

/** Trees of a wood, by what it is made of */
const WOODS: Record<'oak' | 'pine' | 'fir' | 'parasol', string[]> = {
  oak: KIT.broadleaf,
  pine: [...KIT.pine, ...KIT.broadleaf.slice(0, 2)],
  fir: KIT.pine,
  parasol: KIT.parasol,
};

/** The wild land: woods, scrub, stream banks, meadows, rock */
export function scatterScenery(
  ground: Ground,
  land: Land,
  seed: number,
  /** Buildings and their gardens: nothing wild grows on them */
  obstacles: { x: number; z: number }[] = [],
): Placement[] {
  const blocked = new Set(
    obstacles.flatMap((o) => {
      const keys: string[] = [];
      for (let dz = -1; dz <= 1; dz += 1)
        for (let dx = -1; dx <= 1; dx += 1)
          keys.push(
            `${Math.floor(o.x / 12) + dx},${Math.floor(o.z / 12) + dz}`,
          );
      return keys;
    }),
  );
  const random = rng(seed + 21);
  const placements: Placement[] = [];
  const half = (ground.relief.size - 1) * ground.relief.cell * 0.5;
  const step = 12;
  const put = (
    model: string,
    x: number,
    y: number,
    z: number,
    rotation: number,
    scale: number,
  ) => placements.push({ model, x, y, z, rotation, scale });
  for (let z = -half; z < half; z += step)
    for (let x = -half; x < half; x += step) {
      const px = x + random() * step;
      const pz = z + random() * step;
      const r1 = random();
      const r2 = random();
      const r3 = random();
      const r4 = random();
      // The sea first: most of the square is water, and that is cheap to see
      if (ground.macro(px, pz) < 3) continue;
      if (blocked.has(`${Math.floor(px / 12)},${Math.floor(pz / 12)}`))
        continue;
      if (land.villageReach(px, pz) < 0.8) continue;
      const { height: h, road, stream } = ground.probe(px, pz);
      if (h < 2.5 || land.underLake(px, pz, h)) continue;
      // Not through a viewpoint's platform nor a house
      if (ground.onPad(px, pz, 2)) continue;
      // Not in the water, nor on its very edge
      if (stream && stream.distance < stream.width / 2 + 1.5) continue;
      const field = land.cropAt(px, pz, road, stream);
      const slope = land.slope(px, pz);
      if (field.crop !== CROP.none) {
        // Grazing land keeps its shade trees, the herd's shelter at noon
        if (
          field.crop === CROP.pasture &&
          field.edge > 5 &&
          road > TREE_ROAD_CLEARANCE &&
          r1 < 0.008 + land.groves(px, pz) * 0.035
        )
          put(
            pick(KIT.broadleaf, r2),
            px,
            h - 0.2,
            pz,
            r3 * 6.283,
            r4 < 0.25 ? 1.5 + r4 : 1 + r4 * 0.4,
          );
        continue;
      }
      const cover = land.cover(px, pz, h, slope);
      const turn = r3 * 6.283;

      // Hedgerow trees: an oak or a poplar now and then along a field's border
      if (field.edge < 3 && land.cropOf(field.i, field.j) !== CROP.none) {
        if (road > TREE_ROAD_CLEARANCE && r1 < 0.07)
          put(
            cover.moisture > 0.5
              ? pick(KIT.poplar, r2)
              : pick(KIT.broadleaf, r2),
            px,
            h - 0.2,
            pz,
            turn,
            0.9 + r4 * 0.35,
          );
        continue;
      }

      // Rock: scree under the cliffs and up high, a few boulders anywhere
      const rocky = cover.rock * (road < 20 ? 0.3 : 1);
      if (road > 7 && r1 < rocky * 0.32 + 0.003) {
        put(pick(KIT.rock, r2), px, h, pz, turn, 0.6 + r2 * 1.5 + rocky * 0.8);
        continue;
      }
      if (slope > 0.8) continue;

      // Stream banks: poplars a few metres back, bushes at the water
      const bank = stream
        ? stream.distance - stream.width / 2
        : cover.stream - 4;
      if (bank < 22 && road > TREE_ROAD_CLEARANCE && h > 3) {
        if (bank > 5 && r1 < 0.32) {
          put(pick(KIT.poplar, r2), px, h - 0.2, pz, turn, 0.85 + r4 * 0.35);
          continue;
        }
        if (r1 < 0.5) {
          put(pick(KIT.bush, r2), px, h, pz, turn, 0.8 + r4 * 0.5);
          continue;
        }
      }

      if (road < TREE_ROAD_CLEARANCE) {
        // Verges: a bush here and there, broom and cistus on the dry
        // ones, a stone kicked aside; never on the tarmac's shoulder
        if (road > 6.5 && slope < 0.6) {
          if (r1 < 0.06)
            put(
              cover.scrub > 0.3 ? pick(KIT.shrub, r2) : pick(KIT.bush, r2),
              px,
              h,
              pz,
              turn,
              0.8 + r4 * 0.7,
            );
          else if (r1 < 0.075)
            put(pick(KIT.rock, r2), px, h, pz, turn, 0.35 + r4 * 0.5);
        }
        continue;
      }

      // Woods: dense inside, a softer edge of young trees and bushes
      const density = smoothstep(0.3, 0.7, cover.wood);
      if (cover.wood > 0.3 && r1 < density * 0.92 + 0.05) {
        const edge = 1 - smoothstep(0.35, 0.65, cover.wood);
        if (r2 < edge * 0.45) {
          put(pick(KIT.bush, r4), px, h, pz, turn, 0.8 + r4 * 0.6);
          continue;
        }
        put(
          pick(WOODS[cover.trees], r2),
          px,
          h - 0.2,
          pz,
          turn,
          (1.05 + r4 * 0.5) * (1 - edge * 0.3),
        );
        continue;
      }

      // Garrigue: scrub in clumps, holm oaks, olives gone wild and Aleppo
      // pines, stones. Enough of it in trees that a dry hill reads as
      // garrigue from across the valley, not as a lawn
      if (cover.scrub > 0.2) {
        if (r1 < cover.scrub * 0.26) {
          put(pick(KIT.shrub, r2), px, h, pz, turn, 1.2 + r4 * 0.9);
          continue;
        }
        if (r1 < cover.scrub * 0.4) {
          put(
            r2 < 0.4
              ? KIT.broadleaf[3]
              : r2 < 0.7
                ? pick(KIT.olive, r4)
                : pick(KIT.pine, r4),
            px,
            h - 0.2,
            pz,
            turn,
            0.65 + r4 * 0.4,
          );
          continue;
        }
        if (r1 < cover.scrub * 0.43) {
          put(pick(KIT.rock, r2), px, h, pz, turn, 0.5 + r4 * 0.6);
          continue;
        }
      }

      // Dunes behind the beaches: umbrella pines and scrub
      if (cover.sand > 0.05 && cover.sand < 0.6) {
        if (r1 < 0.05)
          put(pick(KIT.parasol, r2), px, h - 0.2, pz, turn, 0.85 + r4 * 0.3);
        else if (r1 < 0.1) put(pick(KIT.shrub, r2), px, h, pz, turn, 1.1);
        continue;
      }

      // Alpine grass: stones and a stunted fir
      if (cover.alpine > 0.4) {
        if (r1 < 0.03) put(pick(KIT.rock, r2), px, h, pz, turn, 0.5 + r4);
        else if (r1 < 0.04)
          put(pick(KIT.pine, r2), px, h - 0.2, pz, turn, 0.7 + r4 * 0.3);
        continue;
      }

      // Meadows: a lone tree, the odd one grown huge, a bush; groves where
      // the trees gather
      const grove = land.groves(px, pz);
      if (r1 < grove * 0.16) {
        put(
          r2 < 0.25 ? pick(KIT.bush, r4) : pick(WOODS[cover.trees], r2),
          px,
          h - 0.2,
          pz,
          turn,
          0.85 + r4 * 0.5,
        );
        continue;
      }
      if (r1 < 0.011 + grove * 0.16)
        put(
          pick(cover.trees === 'parasol' ? KIT.parasol : KIT.broadleaf, r2),
          px,
          h - 0.2,
          pz,
          turn,
          r4 < 0.2 ? 1.6 + r4 : 1.05 + r4 * 0.4,
        );
      else if (r1 < 0.03 + grove * 0.16)
        put(pick(KIT.bush, r2), px, h, pz, turn, 0.7 + r4 * 0.6);
    }
  // Boulders round each spring's pool, mostly on its uphill side, where
  // the water comes out from under them
  for (const stream of ground.streams) {
    if (stream.xs.length < 3) continue;
    const x0 = stream.xs[0];
    const z0 = stream.zs[0];
    const flow = Math.atan2(stream.zs[2] - z0, stream.xs[2] - x0);
    const r = stream.widths[0] / 2 + 1.6;
    for (let b = 0; b < 6; b += 1) {
      // Spread over the back half, away from where the water runs off
      const angle = flow + Math.PI + (b / 5 - 0.5) * Math.PI * 1.3;
      const d = r + random() * 1.4;
      const px = x0 + Math.cos(angle) * d;
      const pz = z0 + Math.sin(angle) * d;
      put(
        pick(KIT.rock, random()),
        px,
        ground.height(px, pz) - 0.2,
        pz,
        random() * Math.PI * 2,
        0.9 + random() * 1.3 + (b % 3 === 1 ? 0.9 : 0),
      );
    }
  }
  return placements;
}

/** What the farmland adds: trees on grids, rows, borders */
export interface Farmland {
  /** Olive and fruit trees */
  trees: Placement[];
  /** Vines, lavender, hedges */
  rows: Placement[];
  /** Hay bales in the harvested fields */
  bales: Placement[];
  walls: WallLine[];
}

/** Parcels this far from a road get their rows and borders in 3D, m; the shader draws the rest */
const ROWS_REACH = 140;
const LAVENDER_REACH = 60;
const BORDERS_REACH = 260;
const TREES_REACH = 260;

/** The farmland, parcel by parcel */
export function scatterFarmland(
  ground: Ground,
  land: Land,
  seed: number,
  /** Buildings: fields stop short of them */
  obstacles: { x: number; z: number }[] = [],
): Farmland {
  const out: Farmland = { trees: [], rows: [], bales: [], walls: [] };
  const half = PARCEL_GRID / 2;
  const blocked = new Set(
    obstacles.flatMap((o) => {
      const keys: string[] = [];
      for (let dz = -1; dz <= 1; dz += 1)
        for (let dx = -1; dx <= 1; dx += 1)
          keys.push(
            `${Math.floor(o.x / 12) + dx},${Math.floor(o.z / 12) + dz}`,
          );
      return keys;
    }),
  );
  /** Ground a crop may stand on: not a verge, a bank, the sea, a yard */
  const workable = (x: number, z: number, margin: number) => {
    if (blocked.has(`${Math.floor(x / 12)},${Math.floor(z / 12)}`))
      return false;
    if (ground.roadDistance(x, z) < 6.5 + margin) return false;
    const stream = ground.nearestStream(x, z);
    if (stream && stream.distance < stream.width / 2 + 6 + margin) return false;
    // Nor down the sides of a stream's valley
    if (ground.inStreamValley(x, z, margin)) return false;
    return ground.macro(x, z) > 3 && !land.underLake(x, z);
  };
  for (let j = -half; j < half; j += 1)
    for (let i = -half; i < half; i += 1) {
      const crop = land.cropOf(i, j);
      if (crop === CROP.none) continue;
      const shape = new ParcelShape(i, j);
      const [sx, sz] = shape.seed;
      const reach = land.roadReach(sx, sz);
      if (reach > TREES_REACH) continue;
      const random = rng(
        (seed ^
          Math.imul(i + 4096, 73856093) ^
          Math.imul(j + 4096, 19349663)) >>>
          0,
      );
      const angle = land.angleOf(i, j);
      const ax = Math.cos(angle);
      const az = Math.sin(angle);
      const size = shape.radius();
      // The parcel's frame: u along the rows, v across, from its seed
      const at = (u: number, v: number): [number, number] => [
        sx + ax * u - az * v,
        sz + az * u + ax * v,
      ];
      const grid = (
        spacing: number,
        margin: number,
        place: (x: number, z: number) => void,
      ) => {
        for (let v = -Math.ceil(size / spacing); v <= size / spacing; v += 1)
          for (
            let u = -Math.ceil(size / spacing);
            u <= size / spacing;
            u += 1
          ) {
            const [x, z] = at((u + 0.5) * spacing, (v + 0.5) * spacing);
            if (shape.edge(x, z) < margin || !workable(x, z, 1)) continue;
            place(x, z);
          }
      };
      if (crop === CROP.olives)
        grid(8, 3, (x, z) => {
          const jx = x + (random() - 0.5) * 0.8;
          const jz = z + (random() - 0.5) * 0.8;
          out.trees.push({
            model: pick(KIT.olive, random()),
            x: jx,
            y: ground.height(jx, jz) - 0.15,
            z: jz,
            rotation: random() * 6.283,
            scale: 0.8 + random() * 0.35,
          });
        });
      if (crop === CROP.orchard && reach < ROWS_REACH * 1.5)
        grid(7, 3, (x, z) =>
          out.trees.push({
            model: KIT.broadleaf[Math.floor(random() * 3)],
            x,
            y: ground.height(x, z) - 0.1,
            z,
            rotation: random() * 6.283,
            scale: 0.5 + random() * 0.12,
          }),
        );
      const rows = (
        spacing: number,
        step: number,
        margin: number,
        place: (x: number, z: number) => void,
      ) => {
        for (let v = -Math.ceil(size / spacing); v <= size / spacing; v += 1)
          for (let u = -Math.ceil(size / step); u <= size / step; u += 1) {
            const [x, z] = at(u * step, (v + 0.5) * spacing);
            if (shape.edge(x, z) < margin || !workable(x, z, 0)) continue;
            place(x, z);
          }
      };
      if (crop === CROP.vines && reach < ROWS_REACH)
        rows(2.6, 6, 3.5, (x, z) =>
          out.rows.push({
            model: pick(KIT.vineRow, random()),
            x,
            y: ground.height(x, z),
            z,
            rotation: along(ax, az),
            scale: 1,
          }),
        );
      if (crop === CROP.lavender && reach < LAVENDER_REACH)
        rows(2.6, 1.3, 2, (x, z) =>
          out.rows.push({
            model: pick(KIT.lavender, random()),
            x,
            y: ground.height(x, z),
            z,
            rotation: random() * 6.283,
            scale: 0.85 + random() * 0.3,
          }),
        );
      if (crop === CROP.stubble && random() < 0.6) {
        // A few round bales where the baler dropped them, along its passes
        const count = 3 + Math.floor(random() * 6);
        for (let b = 0; b < count; b += 1) {
          const [x, z] = at((random() - 0.5) * size, (random() - 0.5) * size);
          if (shape.edge(x, z) < 5 || !workable(x, z, 2)) continue;
          out.bales.push({
            model: 'Bale',
            x,
            y: ground.height(x, z),
            z,
            rotation: along(ax, az) + (random() - 0.5) * 0.4,
            scale: 1,
          });
        }
      }
      if (reach < BORDERS_REACH)
        borders(ground, land, shape, random, workable, out);
    }
  return out;
}

/** Hedges and dry-stone walls along a parcel's sides */
function borders(
  ground: Ground,
  land: Land,
  shape: ParcelShape,
  random: () => number,
  workable: (x: number, z: number, margin: number) => boolean,
  out: Farmland,
) {
  const own = land.borderOf(shape.i, shape.j);
  for (let k = 0; k < shape.corners.length; k += 1) {
    const [ni, nj] = shape.across[k];
    if (!Number.isFinite(ni)) continue;
    const other = land.cropOf(ni, nj);
    // A side shared by two fields is drawn once, by the first of the two
    if (
      other !== CROP.none &&
      (nj < shape.j || (nj === shape.j && ni < shape.i))
    )
      continue;
    const kind = Math.max(own, other !== CROP.none ? land.borderOf(ni, nj) : 0);
    if (kind === BORDER.grass) continue;
    const [ax, az] = shape.corners[k];
    const [bx, bz] = shape.corners[(k + 1) % shape.corners.length];
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 4) continue;
    const dx = (bx - ax) / length;
    const dz = (bz - az) / length;
    if (kind === BORDER.hedge) {
      // Segments of 6 m laid a little overlapped, a gap for a gate now and then
      const count = Math.max(1, Math.round(length / 5.5));
      const spacing = length / count;
      for (let s = 0; s < count; s += 1) {
        const x = ax + dx * spacing * (s + 0.5);
        const z = az + dz * spacing * (s + 0.5);
        if (!workable(x, z, 1) || random() < 0.06) continue;
        out.rows.push({
          model: pick(KIT.hedge, random()),
          x,
          y: ground.height(x, z) - 0.1,
          z,
          rotation: along(dx, dz),
          scale: spacing / 5.5,
        });
      }
    } else {
      // Walls run in stretches, broken where a road or a stream cuts them
      let line: WallLine = [];
      const flush = () => {
        // A stub of a few metres reads as a ruin: walls of 18 m or more only
        if (line.length > 6) out.walls.push(line);
        line = [];
      };
      for (let t = 0; t <= length; t += 3) {
        const x = ax + dx * t;
        const z = az + dz * t;
        if (!workable(x, z, 0.5) || ground.slope(x, z) > 0.5) {
          flush();
          continue;
        }
        line.push([x, ground.height(x, z), z]);
      }
      flush();
    }
  }
}

/** Side of a tile of grass, m */
export const GROUND_TILE = 32;

/** The grass, flowers, small shrubs and reeds of one tile, the same every time it is asked */
export function scatterGroundTile(
  ground: Ground,
  land: Land,
  seed: number,
  tileX: number,
  tileZ: number,
): Placement[] {
  const random = rng(
    (seed ^ Math.imul(tileX, 73856093) ^ Math.imul(tileZ, 19349663)) >>> 0,
  );
  const placements: Placement[] = [];
  const step = 1.8;
  const x0 = tileX * GROUND_TILE;
  const z0 = tileZ * GROUND_TILE;
  const lake = land.lake;
  for (let z = 0; z < GROUND_TILE; z += step)
    for (let x = 0; x < GROUND_TILE; x += step) {
      const px = x0 + x + random() * step;
      const pz = z0 + z + random() * step;
      const r1 = random();
      const r2 = random();
      const r3 = random();
      const { height: h, road, stream } = ground.probe(px, pz);
      if (h < 1.2) continue;
      if (road < 5) continue;
      // Not on a square nor in a house
      if (ground.onPad(px, pz, 0.3)) continue;
      const turn = r3 * 6.283;
      // Reeds where the water meets the land: streams and the lake's shore
      const wet = stream ? stream.distance - stream.width / 2 : 99;
      const shore =
        Math.hypot(px - lake.at[0], pz - lake.at[1]) < lake.radius * 1.8
          ? h - lake.level
          : 99;
      if ((wet > -0.6 && wet < 2.2) || (shore > -0.3 && shore < 1.2)) {
        if (r1 < 0.55)
          placements.push({
            model: pick(KIT.reeds, r2),
            x: px,
            y: h - 0.15,
            z: pz,
            rotation: turn,
            scale: 0.8 + r2 * 0.5,
          });
        continue;
      }
      if (wet < -0.6 || shore <= -0.3 || h < 3.2) continue;
      const slope = land.slope(px, pz);
      if (slope > 0.7) continue;
      const cover = land.cover(px, pz, h, slope);
      // The garrigue's small shrubs: rosemary, thyme, cistus
      if (cover.scrub > 0.25 && r1 < cover.scrub * 0.16) {
        if (land.cropAt(px, pz, road, stream).crop === CROP.none)
          placements.push({
            model: pick(KIT.shrub, r2),
            x: px,
            y: h,
            z: pz,
            rotation: turn,
            scale: 0.5 + r2 * 0.5,
          });
        continue;
      }
      // In a village the street is paved to the house fronts and the
      // gardens are kept: no wild verge there
      const village = land.villageReach(px, pz) < 0.85;
      if (village && road < 13) continue;
      const meadow =
        (1 - cover.wood * 0.6) * (1 - cover.scrub * 0.5) * (1 - cover.sand);
      // Thicker on the verges, where the mower never goes: a band of tall
      // grass gone to seed past the mown shoulder, flowers in drifts
      const verge = village
        ? 0
        : (1 - smoothstep(9, 16, road)) * smoothstep(5, 6.5, road);
      if (r1 > meadow * (0.2 + verge * 0.75)) continue;
      if (verge < 0.2 && land.cropAt(px, pz, road, stream).crop !== CROP.none)
        continue;
      // Flowers come in drifts of one kind: poppies here, daisies further
      const drift = land.flowers(px, pz);
      const kind =
        KIT.flowers[
          Math.floor(
            hash2(Math.floor(px / 23), Math.floor(pz / 23)) *
              KIT.flowers.length,
          )
        ];
      // The verge grows two or three clumps to a meadow's one
      const clumps = 1 + Math.floor(verge * 2.4);
      for (let c = 0; c < clumps; c += 1) {
        const a = c === 0 ? r2 : random();
        const b = c === 0 ? r3 : random();
        const flower = a < drift * 0.45 + verge * (0.2 + drift * 0.3);
        const tall = !flower && a < 0.2 + verge * 0.5;
        // The short grass is the carpet's (see GrassField): here only
        // what stands out of it
        if (!flower && !tall) continue;
        placements.push({
          model: flower
            ? b < 0.75
              ? kind
              : pick(KIT.flowers, b * 4)
            : tall
              ? pick(KIT.meadow, b)
              : pick(KIT.tuft, b),
          x: c === 0 ? px : px + (random() - 0.5) * step,
          y: h,
          z: c === 0 ? pz : pz + (random() - 0.5) * step,
          rotation: c === 0 ? turn : random() * 6.283,
          scale: (0.5 + a * 0.35) * (1 + verge * 0.5),
        });
      }
    }
  return placements;
}

/**
 * Roads into the villages lined with trees, as in the south: plane trees
 * on the way into a village, cypresses where a road climbs to one.
 */
export function scatterAvenues(
  ground: Ground,
  land: Land,
  roads: {
    edge: { id: string; profile?: string };
    xs: Float32Array;
    zs: Float32Array;
    distances: Float32Array;
  }[],
): Placement[] {
  const placements: Placement[] = [];
  for (const road of roads) {
    let planted = 0;
    for (let k = 1; k + 1 < road.xs.length; k += 1) {
      if (road.distances[k] < planted) continue;
      // Only on the approach: from 1.1 to 2.6 village radii out
      const reach = land.villageReach(road.xs[k], road.zs[k]);
      if (reach < 1.1 || reach > 2.6) continue;
      const cypress = ground.slope(road.xs[k], road.zs[k]) > 0.08;
      planted = road.distances[k] + (cypress ? 11 : 16);
      const tx = road.xs[k + 1] - road.xs[k - 1];
      const tz = road.zs[k + 1] - road.zs[k - 1];
      const length = Math.hypot(tx, tz) || 1;
      for (const side of [1, -1]) {
        const x = road.xs[k] - (tz / length) * side * 8.5;
        const z = road.zs[k] + (tx / length) * side * 8.5;
        if (ground.roadDistance(x, z) < 7.5 || ground.onPad(x, z, 2)) continue;
        const h = ground.height(x, z);
        if (h < 3) continue;
        placements.push({
          model: cypress
            ? KIT.cypress[k % KIT.cypress.length]
            : KIT.plane[k % KIT.plane.length],
          x,
          y: h - 0.2,
          z,
          rotation: k * 1.7,
          scale: cypress ? 1.0 + (k % 3) * 0.06 : 1.0 + (k % 4) * 0.05,
        });
      }
    }
  }
  return placements;
}

/**
 * The start, on the harbour road: the first thing every rider sees. Left to
 * the fields it was a bare pasture; it gets young trees in clumps on both
 * sides, the green that makes the island, thinning out after 400 m.
 */
export function scatterStartGrove(
  ground: Ground,
  land: Land,
  roads: {
    edge: { from: string; to: string };
    xs: Float32Array;
    zs: Float32Array;
    distances: Float32Array;
  }[],
  seed: number,
): Placement[] {
  const start = roads.find(
    (road) => road.edge.from === 'harbour' || road.edge.to === 'harbour',
  );
  if (!start) return [];
  const random = rng(seed + 131);
  const out: Placement[] = [];
  const n = start.xs.length;
  const last = start.distances[n - 1];
  for (let k = 1; k + 1 < n; k += 1) {
    const s =
      start.edge.from === 'harbour'
        ? start.distances[k]
        : last - start.distances[k];
    if (s > 420) continue;
    const density = 1 - smoothstep(250, 420, s);
    const tx = start.xs[k + 1] - start.xs[k - 1];
    const tz = start.zs[k + 1] - start.zs[k - 1];
    const length = Math.hypot(tx, tz) || 1;
    for (const side of [1, -1])
      for (let row = 0; row < 3; row += 1) {
        if (random() > density * 0.55) continue;
        const offset = TREE_ROAD_CLEARANCE + row * 9 + random() * 9;
        const along = (random() - 0.5) * 4;
        const x =
          start.xs[k] - (tz / length) * side * offset + (tx / length) * along;
        const z =
          start.zs[k] + (tx / length) * side * offset + (tz / length) * along;
        // In clumps, with glades between: a grove, not a plantation
        if (random() > 0.35 + land.groves(x, z) * 0.65) continue;
        if (ground.roadDistance(x, z) < TREE_ROAD_CLEARANCE) continue;
        if (ground.onPad(x, z, 2)) continue;
        const h = ground.height(x, z);
        if (h < 2.5 || ground.slope(x, z) > 0.4) continue;
        if (out.some((p) => Math.hypot(p.x - x, p.z - z) < 4.5)) continue;
        const r = random();
        out.push({
          model:
            r < 0.3
              ? pick(KIT.bush, random())
              : r < 0.45
                ? pick(KIT.olive, random())
                : pick(KIT.broadleaf, random()),
          x,
          y: h - 0.2,
          z,
          rotation: random() * 6.283,
          // Young trees: the rider sees over them to the sea and the hills
          scale: r < 0.3 ? 0.8 + random() * 0.5 : 0.65 + random() * 0.4,
        });
      }
  }
  return out;
}
