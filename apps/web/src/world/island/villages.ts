import { rng } from '../scene/random';
import type { Ground, Pad } from './ground';
import { NODES, type PlanNode } from './plan';
import { ROW_VARIANTS } from './render/buildings';
import { KIT } from './render/kit';
import { CAR_COLOURS, CHURCH } from './render/props';
import { ROAD_HALF_WIDTH, type RoadSegment } from './roads';
import type { Placement, WallLine } from './scatter';

/**
 * The villages, composed the way southern villages grew: along their main
 * street, around a square. The square opens on one side of the street with
 * its fountain, its plane trees, its benches and a café, the church facing
 * it across the square. Terraced houses line the street shoulder to
 * shoulder near the heart (three or four floors), broken by alleys; further
 * out the houses stand alone behind their garden walls. The village's name
 * stands on every road in and out.
 */

export type VillageKind = 'port' | 'seaside' | 'village' | 'hill' | 'cove';

/** The villages' names and characters, by plan node */
export const VILLAGES: Record<
  string,
  { name: string; kind: VillageKind; street?: string[] }
> = {
  // On its clifftop along the seafront, the harbour below
  harbour: {
    name: 'Port-Azur',
    kind: 'port',
    street: ['seafront-east', 'seafront-west'],
  },
  beaches: { name: 'Les Salines', kind: 'seaside', street: ['beach-road'] },
  west: { name: 'Sant-Elm', kind: 'village', street: ['west-coast-north'] },
  'north-west': { name: 'Roccasca', kind: 'village' },
  east: { name: 'Montaurel', kind: 'hill' },
  'saint-pons': { name: 'Saint-Pons', kind: 'hill' },
  'la-garde': { name: 'La Garde', kind: 'hill' },
  'les-mas': { name: 'Les Mas', kind: 'village' },
  'old-town': { name: 'Vièlha', kind: 'village' },
  // The fishing ports at the head of their coves
  'port-ouest': {
    name: 'Cala Bianca',
    kind: 'cove',
    street: ['west-corniche', 'west-shore'],
  },
  'port-est': {
    name: 'Port-Merle',
    kind: 'cove',
    street: ['east-shore-south', 'east-shore-north'],
  },
};

/** How many lone houses the kit generates: House_0 to House_13 */
export const HOUSE_VARIANTS = 14;

/** How far each kind reaches from its centre, m: the heart, then the outskirts */
const REACH: Record<VillageKind, { core: number; outskirts: number }> = {
  port: { core: 260, outskirts: 420 },
  seaside: { core: 110, outskirts: 220 },
  village: { core: 95, outskirts: 190 },
  hill: { core: 90, outskirts: 180 },
  cove: { core: 80, outskirts: 160 },
};

/** A paved square, level, for the renderer to lay */
export interface Square {
  x: number;
  y: number;
  z: number;
  /** Unit vector along the street */
  dx: number;
  dz: number;
  width: number;
  depth: number;
}

export interface VillageSign {
  x: number;
  y: number;
  z: number;
  rotation: number;
  name: string;
  end: boolean;
}

export interface Villages {
  /** Houses and landmarks, by model name: Row_n, House_n, Church */
  buildings: Placement[];
  /** Fountains, benches, lamps, cafés, beach things */
  props: Placement[];
  /** Plane trees on the squares, trees in the gardens */
  trees: Placement[];
  walls: WallLine[];
  squares: Square[];
  /** Pavements along the terraces: their kerb line, on the ground */
  pavements: [number, number, number][][];
  signs: VillageSign[];
  pads: Pad[];
  /** Where each village is, for the land and the scatter */
  places: { x: number; z: number; radius: number }[];
}

/** The tarmac's edge, the kerb, the pavement: house fronts stand this far from the centreline, m */
const KERB = ROAD_HALF_WIDTH + 1.4;
const PAVEMENT = 2;
const FRONT = KERB + PAVEMENT;
/** Terraced houses are this deep */
const ROW_DEPTH = 8;

/** A road's point, height and heading at arc length s */
function roadAt(road: RoadSegment, s: number) {
  const d = road.distances;
  const n = d.length;
  const clamped = Math.min(d[n - 1], Math.max(0, s));
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (d[mid] <= clamped) lo = mid;
    else hi = mid;
  }
  const t = (clamped - d[lo]) / Math.max(1e-6, d[hi] - d[lo]);
  const tx = road.xs[hi] - road.xs[lo];
  const tz = road.zs[hi] - road.zs[lo];
  const length = Math.hypot(tx, tz) || 1;
  return {
    x: road.xs[lo] + tx * t,
    z: road.zs[lo] + tz * t,
    y: road.ys[lo] + (road.ys[hi] - road.ys[lo]) * t,
    tx: tx / length,
    tz: tz / length,
  };
}

/** Turn that points a model's front (+z) along (fx, fz) */
const facing = (fx: number, fz: number) => Math.atan2(fx, fz);

export function planVillages(
  ground: Ground,
  roads: RoadSegment[],
  nodeAt: (node: PlanNode) => [number, number],
  seed: number,
): Villages {
  const out: Villages = {
    buildings: [],
    props: [],
    trees: [],
    walls: [],
    squares: [],
    pavements: [],
    signs: [],
    pads: [],
    places: [],
  };
  /** Rectangles already built on: nothing overlaps */
  const taken: { x: number; z: number; r: number }[] = [];
  const free = (x: number, z: number, r: number) =>
    taken.every((t) => Math.hypot(t.x - x, t.z - z) > t.r + r);
  const claim = (x: number, z: number, r: number) => taken.push({ x, z, r });

  for (const node of NODES) {
    const village = VILLAGES[node.id];
    if (!village) continue;
    const random = rng(seed + node.id.length * 977 + Math.round(node.at[0]));
    const [cx, cz] = nodeAt(node);
    const reach = REACH[village.kind];
    out.places.push({ x: cx, z: cz, radius: reach.outskirts });

    // The main street: the road passing nearest the centre
    let main: RoadSegment | null = null;
    let mainS = 0;
    let best = Infinity;
    for (const road of roads) {
      if (village.street && !village.street.includes(road.edge.id)) continue;
      for (let k = 0; k < road.xs.length; k += 1) {
        const d = Math.hypot(road.xs[k] - cx, road.zs[k] - cz);
        // Away from the road's ends: a junction is no place for a square
        const inside =
          road.distances[k] > 40 &&
          road.distances[road.distances.length - 1] - road.distances[k] > 40;
        if (d < best && inside) {
          best = d;
          main = road;
          mainS = road.distances[k];
        }
      }
    }
    if (!main) continue;

    /** Is this rectangle clear of roads (but its street), streams and the sea? */
    const clear = (
      x: number,
      z: number,
      ux: number,
      uz: number,
      halfWidth: number,
      halfDepth: number,
      street: number,
    ) => {
      for (const a of [-1, -0.5, 0, 0.5, 1])
        for (const b of [-1, -0.5, 0, 0.5, 1]) {
          const px = x + ux * a * halfWidth - uz * b * halfDepth;
          const pz = z + uz * a * halfWidth + ux * b * halfDepth;
          const { height, road, stream } = ground.probe(px, pz);
          if (road < street) return false;
          if (stream && stream.distance < stream.width / 2 + 8) return false;
          if (ground.inStreamValley(px, pz, 2)) return false;
          if (ground.macro(px, pz) < 1.5 || height < 1.2) return false;
        }
      return true;
    };

    // The square, on whichever side of the street has room for it; a
    // little further along it if neither has (a cove's port, between the
    // water and the slope)
    const square = { width: 30, depth: 22 };
    let squareSide = 0;
    let at = roadAt(main, mainS);
    const streetLength = main.distances[main.distances.length - 1];
    search: for (const off of [0, 30, -30, 60, -60, 90, -90, 120, -120]) {
      const s = mainS + off;
      if (s < 40 || s > streetLength - 40) continue;
      const here = roadAt(main, s);
      for (const side of [1, -1]) {
        const nx = -here.tz * side;
        const nz = here.tx * side;
        const sx = here.x + nx * (KERB + square.depth / 2);
        const sz = here.z + nz * (KERB + square.depth / 2);
        const level =
          Math.abs(ground.macro(sx, sz) - here.y) < 6 &&
          clear(
            sx,
            sz,
            here.tx,
            here.tz,
            square.width / 2,
            square.depth / 2 - 2,
            4,
          );
        if (level) {
          squareSide = side;
          at = here;
          mainS = s;
          break search;
        }
      }
    }
    if (squareSide) {
      const nx = -at.tz * squareSide;
      const nz = at.tx * squareSide;
      const sx = at.x + nx * (KERB + square.depth / 2);
      const sz = at.z + nz * (KERB + square.depth / 2);
      const y = at.y + 0.08;
      out.squares.push({
        x: sx,
        y,
        z: sz,
        dx: at.tx,
        dz: at.tz,
        width: square.width,
        depth: square.depth,
      });
      out.pads.push({
        x: sx,
        z: sz,
        dx: at.tx,
        dz: at.tz,
        halfWidth: square.width / 2,
        halfDepth: square.depth / 2,
        y: y - 0.05,
        bank: 6,
      });
      claim(sx, sz, 14);
      // On the square: a fountain in the middle, plane trees down both
      // sides with benches between them, lamps at the corners, a café
      const local = (u: number, v: number): [number, number] => [
        sx + at.tx * u + nx * v,
        sz + at.tz * u + nz * v,
      ];
      out.props.push({
        model: 'Fountain',
        x: sx,
        y,
        z: sz,
        rotation: 0,
        scale: 1,
      });
      for (const u of [-1, 1])
        for (const v of [-7, 0, 7]) {
          const [tx, tz] = local(u * 12, v);
          out.trees.push({
            model: KIT.plane[Math.floor(random() * KIT.plane.length)],
            x: tx,
            y: y - 0.2,
            z: tz,
            rotation: random() * 6.28,
            scale: 0.9 + random() * 0.15,
          });
          if (v !== 0) continue;
          const [bx, bz] = local(u * 9.5, 0);
          out.props.push({
            model: 'Bench',
            x: bx,
            y,
            z: bz,
            // Facing the fountain
            rotation: facing(-at.tx * u, -at.tz * u),
            scale: 1,
          });
        }
      for (const u of [-1, 1])
        for (const v of [-1, 1]) {
          const [lx, lz] = local(u * 14, v * 10);
          out.props.push({
            model: 'Lamp',
            x: lx,
            y,
            z: lz,
            rotation: 0,
            scale: 1,
          });
        }
      const [kx, kz] = local(-8, 6.5);
      out.props.push({
        model: `Cafe_${Math.floor(random() * 3)}`,
        x: kx,
        y,
        z: kz,
        rotation: facing(-nx, -nz),
        scale: 1,
      });

      // The church across the square, its front to the street. Facing the
      // street, the model's +x runs along -side × the street's heading
      const fp = CHURCH.footprint;
      const lx = -squareSide * at.tx;
      const lz = -squareSide * at.tz;
      // Its steps' edge (local z = maxZ, middle of x) on the square's far side
      const midX = (fp.minX + fp.maxX) / 2;
      const chx = sx + nx * (square.depth / 2 + fp.maxZ) - lx * midX;
      const chz = sz + nz * (square.depth / 2 + fp.maxZ) - lz * midX;
      const toWorld = (u: number, v: number): [number, number] => [
        chx + lx * u - nx * v,
        chz + lz * u - nz * v,
      ];
      const [ccx, ccz] = toWorld(midX, (fp.minZ + fp.maxZ) / 2);
      const halfX = (fp.maxX - fp.minX) / 2;
      const halfZ = (fp.maxZ - fp.minZ) / 2;
      if (
        free(ccx, ccz, 6) &&
        clear(ccx, ccz, at.tx, at.tz, halfX + 1, halfZ + 1, 7) &&
        Math.abs(ground.macro(ccx, ccz) - y) < 8
      ) {
        out.buildings.push({
          model: 'Church',
          x: chx,
          y,
          z: chz,
          rotation: facing(-nx, -nz),
          scale: 1,
        });
        out.pads.push({
          x: ccx,
          z: ccz,
          dx: at.tx,
          dz: at.tz,
          halfWidth: halfX + 1,
          halfDepth: halfZ + 1,
          y: y - 0.05,
          bank: 6,
        });
        claim(ccx, ccz, Math.max(halfX, halfZ));
      }
    }

    // The terraces: down both sides of the street, both ways from the square
    const length = main.distances[main.distances.length - 1];
    for (const side of [1, -1])
      for (const dir of [1, -1]) {
        let s = mainS;
        // Past the square on its own side
        if (side === squareSide) s += dir * (square.width / 2 + 2);
        else s += dir * 3;
        let row: Placement[] = [];
        let rowVariants: (typeof ROW_VARIANTS)[number][] = [];
        let pavementStart = s;
        let sinceAlley = 0;
        const endRow = (until: number) => {
          if (row.length) {
            // The row's ends turn their dressed side to the open ground.
            // A house facing the street has its +x along -side × the
            // street, so the walk's way ahead (dir) is +x when -side × dir > 0
            const ahead: 'left' | 'right' = -side * dir > 0 ? 'right' : 'left';
            const behind: 'left' | 'right' =
              ahead === 'right' ? 'left' : 'right';
            const dress = (index: number, corner: 'left' | 'right') => {
              const swap = ROW_VARIANTS.find(
                (c) =>
                  c.corner === corner && c.width === rowVariants[index].width,
              );
              if (swap) row[index].model = swap.name;
            };
            dress(row.length - 1, ahead);
            if (row.length > 1) dress(0, behind);
            out.buildings.push(...row);
            // The pavement in front of the row
            const line: [number, number, number][] = [];
            const a = Math.min(pavementStart, until);
            const b = Math.max(pavementStart, until);
            for (let t = a; t <= b; t += 3) {
              const p = roadAt(main!, t);
              line.push([
                p.x - p.tz * side * (KERB + PAVEMENT / 2),
                p.y + 0.12,
                p.z + p.tx * side * (KERB + PAVEMENT / 2),
              ]);
            }
            if (line.length > 1) out.pavements.push(line);
          }
          row = [];
          rowVariants = [];
          sinceAlley = 0;
        };
        while (Math.abs(s - mainS) < reach.core && s > 30 && s < length - 30) {
          // An alley every few houses: a gap of 3.5 m
          if (row.length && sinceAlley >= 4 + Math.floor(random() * 3)) {
            endRow(s);
            s += dir * 3.5;
            pavementStart = s;
            continue;
          }
          const fromHeart = Math.abs(s - mainS) / reach.core;
          // Taller at the heart, lower towards the edge of the village
          const floors =
            fromHeart < 0.4 ? (random() < 0.4 ? 4 : 3) : random() < 0.6 ? 2 : 3;
          const choices = ROW_VARIANTS.filter(
            (v) => !v.corner && v.floors === floors,
          );
          const variant = choices[Math.floor(random() * choices.length)];
          const w = variant.width;
          const middle = roadAt(main, s + (dir * w) / 2);
          const nx = -middle.tz * side;
          const nz = middle.tx * side;
          const hx = middle.x + nx * (FRONT + ROW_DEPTH / 2);
          const hz = middle.z + nz * (FRONT + ROW_DEPTH / 2);
          // The street must not bend much under one house
          const a = roadAt(main, s);
          const b = roadAt(main, s + dir * w);
          const bend = Math.abs(a.tx * b.tz - a.tz * b.tx);
          const fits =
            bend < 0.2 &&
            free(hx, hz, w / 2) &&
            clear(
              hx,
              hz,
              middle.tx,
              middle.tz,
              w / 2 - 0.3,
              ROW_DEPTH / 2,
              6,
            ) &&
            Math.abs(ground.macro(hx, hz) - middle.y) < 5;
          if (!fits) {
            endRow(s);
            s += dir * 4;
            pavementStart = s;
            continue;
          }
          const y = middle.y + 0.12;
          row.push({
            model: variant.name,
            x: hx,
            y,
            z: hz,
            rotation: facing(-nx, -nz),
            scale: 1,
          });
          rowVariants.push(variant);
          out.pads.push({
            x: hx,
            z: hz,
            dx: middle.tx,
            dz: middle.tz,
            halfWidth: w / 2,
            halfDepth: ROW_DEPTH / 2 + 1,
            y: y - 0.1,
            bank: 4,
          });
          claim(hx, hz, w / 2 - 0.2);
          sinceAlley += 1;
          s += dir * w;
        }
        endRow(s);
      }

    // The outskirts: houses on their own, set back behind a garden wall
    for (const road of roads)
      for (let k = 0; k < road.xs.length; k += 4) {
        const d = Math.hypot(road.xs[k] - cx, road.zs[k] - cz);
        if (d < reach.core * 0.8 || d > reach.outskirts) continue;
        if (random() > 0.55) continue;
        const p = roadAt(road, road.distances[k]);
        for (const side of [1, -1]) {
          if (random() > 0.6) continue;
          const nx = -p.tz * side;
          const nz = p.tx * side;
          const setback = FRONT + 8 + random() * 4;
          const hx = p.x + nx * setback;
          const hz = p.z + nz * setback;
          if (!free(hx, hz, 8)) continue;
          if (!clear(hx, hz, p.tx, p.tz, 6, 5, 6)) continue;
          if (ground.slope(hx, hz) > 0.3) continue;
          const variant = Math.floor(random() * HOUSE_VARIANTS);
          const y = ground.height(hx, hz);
          out.buildings.push({
            model: `House_${variant}`,
            x: hx,
            y,
            z: hz,
            rotation: facing(-nx, -nz) + (random() < 0.3 ? Math.PI / 2 : 0),
            scale: 1,
          });
          out.pads.push({
            x: hx,
            z: hz,
            dx: p.tx,
            dz: p.tz,
            halfWidth: 6,
            halfDepth: 5,
            y: y - 0.05,
            bank: 5,
          });
          claim(hx, hz, 8);
          // The garden wall along the road, a gate in it
          const wall: WallLine = [];
          for (const u of [-9, -5, -1.2]) {
            const wx = p.x + nx * (FRONT + 1.5) + p.tx * u;
            const wz = p.z + nz * (FRONT + 1.5) + p.tz * u;
            wall.push([wx, ground.height(wx, wz), wz]);
          }
          out.walls.push(wall);
          const wall2: WallLine = [];
          for (const u of [1.2, 5, 9]) {
            const wx = p.x + nx * (FRONT + 1.5) + p.tx * u;
            const wz = p.z + nz * (FRONT + 1.5) + p.tz * u;
            wall2.push([wx, ground.height(wx, wz), wz]);
          }
          out.walls.push(wall2);
          // The car, parked in the garden beside the house, nose to the
          // road, more often than not
          if (random() < 0.6) {
            const u = (random() < 0.5 ? 1 : -1) * (10.6 + random() * 0.8);
            const along = FRONT + 4.6 + random();
            const vx = p.x + nx * along + p.tx * u;
            const vz = p.z + nz * along + p.tz * u;
            if (
              free(vx, vz, 2.4) &&
              ground.slope(vx, vz) < 0.2 &&
              !ground.inStreamValley(vx, vz, 3)
            ) {
              out.props.push({
                model: `Car_${Math.floor(random() * CAR_COLOURS.length)}`,
                x: vx,
                y: ground.height(vx, vz),
                z: vz,
                rotation: facing(-nx, -nz) + (random() - 0.5) * 0.3,
                scale: 1,
              });
              claim(vx, vz, 2.4);
            }
          }
          // A tree in the garden: an olive, a cypress or a fruit tree
          const gx = hx + p.tx * 8 * (random() < 0.5 ? 1 : -1) - nx * 2;
          const gz = hz + p.tz * 8 * (random() < 0.5 ? 1 : -1) - nz * 2;
          const pickTree = random();
          // Not through the car
          if (free(gx, gz, 1.5))
            out.trees.push({
              model:
                pickTree < 0.4
                  ? KIT.olive[Math.floor(random() * 4)]
                  : pickTree < 0.7
                    ? KIT.cypress[Math.floor(random() * 4)]
                    : KIT.broadleaf[Math.floor(random() * 3)],
              x: gx,
              y: ground.height(gx, gz) - 0.2,
              z: gz,
              rotation: random() * 6.28,
              scale: pickTree >= 0.7 ? 0.55 : 0.85,
            });
        }
      }

    // A bus shelter at the edge of the heart, on the far side from the square
    {
      const s = Math.min(length - 40, mainS + reach.core * 0.85);
      const p = roadAt(main, s);
      const side = squareSide ? -squareSide : 1;
      const nx = -p.tz * side;
      const nz = p.tx * side;
      const x = p.x + nx * (KERB + 1.6);
      const z = p.z + nz * (KERB + 1.6);
      if (free(x, z, 2) && clear(x, z, p.tx, p.tz, 1.6, 0.9, KERB)) {
        out.props.push({
          model: 'BusShelter',
          x,
          y: p.y + 0.12,
          z,
          rotation: facing(-nx, -nz),
          scale: 1,
        });
        claim(x, z, 2);
      }
    }

    // A seaside village's beach, below it: parasols and sunbeds along the
    // water, a row of beach huts at the back of the sand
    if (village.kind === 'seaside') beach(ground, cx, cz, random, out);

    // The village's name on every road in and out
    for (const road of roads) {
      const n = road.xs.length;
      for (let k = 1; k < n; k += 1) {
        const d0 = Math.hypot(road.xs[k - 1] - cx, road.zs[k - 1] - cz);
        const d1 = Math.hypot(road.xs[k] - cx, road.zs[k] - cz);
        const edge = reach.outskirts * 1.05;
        if ((d0 - edge) * (d1 - edge) > 0) continue;
        const p = roadAt(road, road.distances[k]);
        // Travelling inwards: along the road if it heads for the centre
        const inward = d1 < d0 ? 1 : -1;
        const ix = p.tx * inward;
        const iz = p.tz * inward;
        for (const end of [false, true]) {
          // Drivers keep right: the entry sign on the right coming in, the
          // end sign on the right going out
          const travel = end ? -1 : 1;
          // Right of a heading (vx, vz) is (-vz, vx) on the island's map
          const rx = -iz * travel;
          const rz = ix * travel;
          const offset = ROAD_HALF_WIDTH + 2.2;
          const x = p.x + rx * offset;
          const z = p.z + rz * offset;
          out.signs.push({
            x,
            y: ground.height(x, z),
            z,
            // Facing the traffic it is for
            rotation: facing(-ix * travel, -iz * travel),
            name: village.name,
            end,
          });
        }
      }
    }
  }
  return out;
}

/** The beach nearest a village, furnished */
function beach(
  ground: Ground,
  x: number,
  z: number,
  random: () => number,
  out: Villages,
) {
  const shore = ground.nearestShore(x, z);
  if (!shore) return;
  // Along the coast, both ways from the nearest point of it
  const ax = -shore.dz;
  const az = shore.dx;
  for (let t = -160; t <= 160; t += 7) {
    // Find the waterline here: walk out to sea until the sand ends
    let wx = shore.x + ax * t;
    let wz = shore.z + az * t;
    for (let i = 0; i < 40 && ground.macro(wx, wz) > 0.3; i += 1) {
      wx += shore.dx * 2;
      wz += shore.dz * 2;
    }
    for (let i = 0; i < 40 && ground.macro(wx, wz) < 0.3; i += 1) {
      wx -= shore.dx * 2;
      wz -= shore.dz * 2;
    }
    // How deep the sand is, from the water to the first slope
    let depth = 0;
    while (
      depth < 40 &&
      ground.macro(wx - shore.dx * depth, wz - shore.dz * depth) < 3
    )
      depth += 2;
    if (depth < 10) continue;
    const at = (inland: number): [number, number] => [
      wx - shore.dx * inland,
      wz - shore.dz * inland,
    ];
    const out2 = (inland: number) => {
      const [px, pz] = at(inland);
      return { px, pz, py: ground.height(px, pz) };
    };
    if (random() < 0.75) {
      const { px, pz, py } = out2(5 + random() * 3);
      out.props.push({
        model: `Parasol_${Math.floor(random() * 4)}`,
        x: px,
        y: py,
        z: pz,
        rotation: random() * 6.28,
        scale: 1,
      });
      for (const side of [-1, 1]) {
        const sx = px + ax * side * 1.3;
        const sz = pz + az * side * 1.3;
        out.props.push({
          model: 'Sunbed',
          x: sx,
          y: ground.height(sx, sz),
          z: sz,
          // Feet to the sea
          rotation: facing(shore.dx, shore.dz),
          scale: 1,
        });
      }
    }
    if (depth > 18 && Math.abs(t) < 90 && random() < 0.7) {
      const { px, pz, py } = out2(depth - 6);
      out.props.push({
        model: `BeachHut_${Math.floor(random() * 4)}`,
        x: px,
        y: py,
        z: pz,
        rotation: facing(shore.dx, shore.dz),
        scale: 1,
      });
    }
  }
}

/**
 * The landmarks of the open land: a refuge at the Col du Pic, chapels at
 * the other cols and on the lighthouse's cape. Each finds level ground a
 * little off the road, facing it.
 */
export function planLandmarks(
  ground: Ground,
  nodeAt: (node: PlanNode) => [number, number],
): { buildings: Placement[]; pads: Pad[] } {
  const buildings: Placement[] = [];
  const pads: Pad[] = [];
  const wanted: Record<string, { model: string; half: number }> = {
    'col-pic': { model: 'Refuge', half: 7 },
    'col-ouest': { model: 'Chapel', half: 5 },
    'col-est': { model: 'Chapel', half: 5 },
    lighthouse: { model: 'Chapel', half: 5 },
  };
  for (const node of NODES) {
    const want = wanted[node.id];
    if (!want) continue;
    const [x, z] = nodeAt(node);
    let placed = false;
    for (let r = 26; r < 90 && !placed; r += 6)
      for (let a = 0; a < 16 && !placed; a += 1) {
        const angle = (a / 16) * Math.PI * 2 + r;
        const px = x + Math.cos(angle) * r;
        const pz = z + Math.sin(angle) * r;
        if (ground.macro(px, pz) < 3) continue;
        if (ground.roadDistance(px, pz) < 13) continue;
        // Level enough for its footprint
        let low = Infinity;
        let high = -Infinity;
        for (const [ox, oz] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
          [0, 0],
        ]) {
          const h = ground.macro(px + ox * want.half, pz + oz * want.half);
          low = Math.min(low, h);
          high = Math.max(high, h);
        }
        if (high - low > 4) continue;
        // Not where the lighthouse stands
        if (
          node.place === 'lighthouse' &&
          Math.hypot(px - x - 40, pz - z - 10) < 25
        )
          continue;
        const y = ground.height(px, pz);
        buildings.push({
          model: want.model,
          x: px,
          y,
          z: pz,
          // Its front to the road
          rotation: facing(x - px, z - pz),
          scale: 1,
        });
        pads.push({
          x: px,
          z: pz,
          dx: 1,
          dz: 0,
          halfWidth: want.half + 1,
          halfDepth: want.half + 1,
          y: y - 0.05,
          bank: 5,
        });
        placed = true;
      }
  }
  return { buildings, pads };
}
