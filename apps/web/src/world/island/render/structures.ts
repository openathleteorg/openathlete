import * as THREE from 'three';

import type { Ground } from '../ground';
import { NODES, type PlanNode } from '../plan';
import { ROAD_HALF_WIDTH, type RoadSegment } from '../roads';
import { type GradientMark, PLACE_NAMES, type Signpost } from '../roadside';
import type { WallLine } from '../scatter';
import type { Crossing } from '../streams';
import { HOUSE_VARIANTS, type Square, type VillageSign } from '../villages';
import { raceArch } from './arches';
import {
  GRAIN,
  boat,
  colSign,
  house,
  houseFar,
  kmStone,
  lighthouse,
  paint,
  quay,
  structureMaterial,
} from './buildings';
import type { NatureSet } from './kit';
import {
  CAR_COLOURS,
  beachHut,
  beachParasol,
  belvedere,
  bench,
  bridge,
  busShelter,
  cafeTerrace,
  car,
  chapel,
  chevronSignGeometry,
  church,
  fountain,
  gate,
  gradientSign,
  guardrail,
  harbourLight,
  hayBale,
  lampPost,
  lavoir,
  poleTurns,
  refuge,
  rowHouseSet,
  signpost,
  stoneWall,
  sunbed,
  trough,
  utilityPole,
  villageSign,
  wires,
} from './props';
import { block, merge, srgb } from './shapes';

/**
 * The island's built things, generated in the same low-poly language as its
 * plants: Mediterranean houses (lime-washed walls, terracotta roofs, painted
 * shutters), a lighthouse, a quay with boats, stone parapets along the
 * mountain roads, kilometre stones, col signs, the start arch in the logo's
 * four colours.
 */

const STONE = srgb(0xddd0b4);
const STONE_DARK = srgb(0xb9a988);

/** The houses as a model set: detailed up close, simple from afar */
export function houseSet(): NatureSet {
  const material = structureMaterial();
  const set: NatureSet = new Map();
  for (let v = 0; v < HOUSE_VARIANTS; v += 1) {
    const near = [{ geometry: house(900 + v), material }];
    set.set(`House_${v}`, {
      name: `House_${v}`,
      near,
      mid: near,
      far: [{ geometry: houseFar(900 + v), material }],
    });
  }
  return set;
}

/** The farms' instanced things: round bales */
export function farmPropSet(): NatureSet {
  const material = structureMaterial();
  const bale = [{ geometry: hayBale(), material }];
  return new Map([
    ['Bale', { name: 'Bale', near: bale, mid: bale, far: bale }],
  ]);
}

/** Wall regions, m: a mesh each, so the camera's frustum culls the rest */
const WALL_REGION = 500;

/** The farmland's dry-stone walls, merged by region */
export function wallMeshes(walls: WallLine[]): THREE.Object3D {
  const group = new THREE.Group();
  group.name = 'walls';
  const material = structureMaterial();
  const regions = new Map<string, THREE.BufferGeometry[]>();
  for (const line of walls) {
    const [x, , z] = line[0];
    const key = `${Math.floor(x / WALL_REGION)},${Math.floor(z / WALL_REGION)}`;
    const list = regions.get(key) ?? [];
    list.push(stoneWall(line, 0.85));
    regions.set(key, list);
  }
  for (const parts of regions.values()) {
    const mesh = new THREE.Mesh(merge(parts), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/**
 * Every building the villages place, as one model set: the lone houses,
 * the terraced houses, the churches, chapels and refuges. Landmarks keep
 * their full model to the horizon: a bell tower is how a village is found.
 */
export function buildingSet(): NatureSet {
  const material = structureMaterial();
  const set: NatureSet = new Map([...houseSet(), ...rowHouseSet()]);
  const landmark = (name: string, geometry: THREE.BufferGeometry) => {
    const parts = [{ geometry, material }];
    set.set(name, { name, near: parts, mid: parts, far: parts });
  };
  landmark('Church', church(3));
  landmark('Chapel', chapel());
  landmark('Refuge', refuge());
  return set;
}

/** Street furniture, beach things, farm things: instanced */
export function propSet(): NatureSet {
  const material = structureMaterial();
  const set: NatureSet = new Map();
  const add = (name: string, geometry: THREE.BufferGeometry) => {
    const parts = [{ geometry, material }];
    set.set(name, { name, near: parts, mid: parts, far: parts });
  };
  add('Fountain', fountain());
  add('Bench', bench());
  add('Lamp', lampPost());
  add('BusShelter', busShelter());
  add('Trough', trough());
  add('Lavoir', lavoir());
  add('Belvedere', belvedere());
  add('Gate', gate());
  add('Bale', hayBale());
  add('Pole', utilityPole());
  add('Delineator', delineator());
  add('Chevrons', chevronSignGeometry(1));
  add('ChevronsLeft', chevronSignGeometry(-1));
  add('Sunbed', sunbed());
  add('HarbourLightRed', harbourLight('red'));
  add('HarbourLightGreen', harbourLight('green'));
  for (let v = 0; v < 3; v += 1) add(`Cafe_${v}`, cafeTerrace(300 + v));
  for (let v = 0; v < CAR_COLOURS.length; v += 1) add(`Car_${v}`, car(v));
  for (let v = 0; v < 4; v += 1) {
    add(`BeachHut_${v}`, beachHut(320 + v));
    add(`Parasol_${v}`, beachParasol(340 + v));
  }
  return set;
}

/**
 * A roadside post, the French J6: white, a black band, a reflector facing
 * each way (red on the right-hand side of the road, white on the left).
 * Its reflectors face along x, the road.
 */
function delineator(): THREE.BufferGeometry {
  const white = srgb(0xf2f0ea);
  return merge([
    paint(block(0.1, 1.0, 0.12, 0, -0.1, 0), white),
    paint(block(0.105, 0.22, 0.125, 0, 0.62, 0), srgb(0x1c1d22)),
    paint(block(0.11, 0.1, 0.05, 0, 0.69, 0), srgb(0xe33b2e)),
    // A rounded cap
    paint(block(0.1, 0.04, 0.12, 0, 0.9, 0), white),
  ]);
}

/** The villages' squares: a paved slab with a kerb of dressed stone */
export function squareMeshes(squares: Square[]): THREE.Object3D {
  const group = new THREE.Group();
  const material = structureMaterial();
  for (const sq of squares) {
    const parts = [
      // The paving, its top 5 cm over the levelled ground
      paint(block(sq.width, 0.5, sq.depth, 0, -0.45, 0), STONE, GRAIN.stone),
    ];
    // The kerb round it
    for (const side of [-1, 1]) {
      parts.push(
        paint(
          block(sq.width + 0.5, 0.22, 0.32, 0, -0.1, side * (sq.depth / 2)),
          STONE_DARK,
          GRAIN.stone,
        ),
      );
      parts.push(
        paint(
          block(0.32, 0.22, sq.depth, side * (sq.width / 2), -0.1, 0),
          STONE_DARK,
          GRAIN.stone,
        ),
      );
    }
    const mesh = new THREE.Mesh(merge(parts), material);
    mesh.position.set(sq.x, sq.y, sq.z);
    // Its width along the street
    mesh.rotation.y = Math.atan2(-sq.dz, sq.dx);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/** Pavements along the terraces: a stone strip, its kerb to the road */
export function pavementMesh(lines: [number, number, number][][]): THREE.Mesh {
  const positions: number[] = [];
  const colours: number[] = [];
  const width = 2;
  const top = STONE.clone().multiplyScalar(0.95);
  const kerb = STONE_DARK;
  for (const line of lines)
    for (let k = 0; k + 1 < line.length; k += 1) {
      const [ax, ay, az] = line[k];
      const [bx, by, bz] = line[k + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const length = Math.hypot(dx, dz) || 1;
      const nx = -dz / length;
      const nz = dx / length;
      const quad = (p: number[][], c: THREE.Color) => {
        for (const v of [p[0], p[1], p[2], p[0], p[2], p[3]]) {
          positions.push(...v);
          colours.push(c.r, c.g, c.b);
        }
      };
      const h = width / 2;
      // The strip's top, then a kerb face down each long edge
      quad(
        [
          [ax - nx * h, ay, az - nz * h],
          [ax + nx * h, ay, az + nz * h],
          [bx + nx * h, by, bz + nz * h],
          [bx - nx * h, by, bz - nz * h],
        ],
        top,
      );
      for (const side of [-1, 1])
        quad(
          side < 0
            ? [
                [ax - nx * h, ay - 0.3, az - nz * h],
                [ax - nx * h, ay, az - nz * h],
                [bx - nx * h, by, bz - nz * h],
                [bx - nx * h, by - 0.3, bz - nz * h],
              ]
            : [
                [ax + nx * h, ay, az + nz * h],
                [ax + nx * h, ay - 0.3, az + nz * h],
                [bx + nx * h, by - 0.3, bz + nz * h],
                [bx + nx * h, by, bz + nz * h],
              ],
          kerb,
        );
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  const mesh = new THREE.Mesh(
    paint(geometry, top, GRAIN.stone),
    structureMaterial(),
  );
  mesh.receiveShadow = true;
  mesh.name = 'pavements';
  return mesh;
}

/** The villages' name signs */
export function signObjects(signs: VillageSign[]): THREE.Object3D {
  const group = new THREE.Group();
  for (const s of signs) {
    const sign = villageSign(s.name, s.end);
    sign.position.set(s.x, s.y, s.z);
    sign.rotation.y = s.rotation;
    sign.traverse((child) => {
      child.castShadow = true;
    });
    group.add(sign);
  }
  return group;
}

/** The power lines' poles, each turned to its line */
export function polePlacements(lines: [number, number, number][][]) {
  return lines.flatMap((line) => {
    const turns = poleTurns(line);
    return line.map(([x, y, z], i) => ({
      model: 'Pole',
      x,
      y,
      z,
      rotation: turns[i],
      scale: 1,
    }));
  });
}

/** Region of a merged roadside mesh, m: the camera's frustum culls the rest */
const ROADSIDE_REGION = 600;

/** Merges many line-built geometries by region, one mesh each */
function byRegion(
  lines: [number, number, number][][],
  build: (line: [number, number, number][]) => THREE.BufferGeometry,
  name: string,
  shadows: boolean,
): THREE.Object3D {
  const group = new THREE.Group();
  group.name = name;
  const material = structureMaterial();
  const regions = new Map<string, THREE.BufferGeometry[]>();
  for (const line of lines) {
    const [x, , z] = line[0];
    const key = `${Math.floor(x / ROADSIDE_REGION)},${Math.floor(z / ROADSIDE_REGION)}`;
    const list = regions.get(key) ?? [];
    list.push(build(line));
    regions.set(key, list);
  }
  for (const parts of regions.values()) {
    const mesh = new THREE.Mesh(merge(parts), material);
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/** The roadside's lines: wires, retaining walls, guardrails */
export function roadsideMeshes(roadside: {
  lines: [number, number, number][][];
  retaining: WallLine[];
  guardrails: [number, number, number][][];
  signposts: Signpost[];
  gradients: GradientMark[];
}): THREE.Object3D {
  const group = new THREE.Group();
  group.name = 'roadside';
  group.add(byRegion(roadside.lines, wires, 'wires', false));
  group.add(
    byRegion(
      roadside.retaining,
      (line) => stoneWall(line, 1.5),
      'retaining',
      true,
    ),
  );
  group.add(byRegion(roadside.guardrails, guardrail, 'guardrails', true));
  for (const s of roadside.signposts) {
    const sign = signpost(s.lines);
    sign.position.set(s.x, s.y, s.z);
    sign.rotation.y = s.rotation;
    group.add(sign);
  }
  for (const g of roadside.gradients) {
    const sign = gradientSign(g.percent);
    sign.position.set(g.x, g.y, g.z);
    sign.rotation.y = g.rotation;
    group.add(sign);
  }
  group.traverse((child) => {
    if (child instanceof THREE.Mesh && child.parent !== group)
      child.castShadow = true;
  });
  return group;
}

/** Stone bridges where the streams pass under the roads */
export function bridgeMeshes(
  crossings: Crossing[],
  roads: RoadSegment[],
): THREE.Object3D {
  const group = new THREE.Group();
  group.name = 'bridges';
  const material = structureMaterial();
  for (const c of crossings) {
    if (c.kind !== 'bridge') continue;
    const geometry = bridge(
      c.span,
      2 * (ROAD_HALF_WIDTH + 1.2),
      Math.max(1.5, c.y - c.bed),
    );
    const along = roadThrough(roads, c);
    const mesh = new THREE.Mesh(
      along ? bendAlong(geometry, along.road, along.s) : geometry,
      material,
    );
    if (!along) {
      // No road found under it (never on the island): laid straight
      mesh.position.set(c.x, c.y, c.z);
      mesh.rotation.y = Math.atan2(-c.dz, c.dx);
    }
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/** The roads with a sprint, and the sprint's line */
const SPRINT_ROADS = [
  'valley-road',
  'beach-road',
  'vineyard-road',
  'back-road-east',
];

/**
 * Where the sprints finish: on each sprint road, the end of its longest
 * level straight (under 2 % for 300 m, nearly straight), at least 400 m
 * from a junction
 */
export function sprintArches(roads: RoadSegment[]) {
  const out: { x: number; y: number; z: number; rotation: number }[] = [];
  for (const id of SPRINT_ROADS) {
    const road = roads.find((r) => r.edge.id === id);
    if (!road || road.length < 900) continue;
    let best: { k: number; score: number } | null = null;
    for (let k = 0; k < road.xs.length; k += 1) {
      const s = road.distances[k];
      if (s < 400 || s > road.length - 400) continue;
      const back = road.distances.findIndex((d) => d >= s - 300);
      const rise = Math.abs(road.ys[k] - road.ys[back]) / 300;
      if (rise > 0.02) continue;
      // Straightness: the chord against the arc over those 300 m
      const chord = Math.hypot(
        road.xs[k] - road.xs[back],
        road.zs[k] - road.zs[back],
      );
      const score = chord / 300 - rise * 4;
      if (!best || score > best.score) best = { k, score };
    }
    if (!best || best.score < 0.93) continue;
    const [tx, tz] = heading(road, best.k);
    out.push({
      x: road.xs[best.k],
      y: road.ys[best.k],
      z: road.zs[best.k],
      rotation: Math.atan2(tx, tz),
    });
  }
  return out;
}

/**
 * The crossing's road, and how far along it the crossing is: the road
 * through the point at the crossing's height and heading (near a junction
 * another road passes close by, at another height)
 */
function roadThrough(
  roads: RoadSegment[],
  c: { x: number; y: number; z: number; dx: number; dz: number },
) {
  let best: { road: RoadSegment; s: number; d: number } | null = null;
  for (const road of roads)
    for (let k = 0; k + 1 < road.xs.length; k += 1) {
      const ax = road.xs[k];
      const az = road.zs[k];
      const ex = road.xs[k + 1] - ax;
      const ez = road.zs[k + 1] - az;
      const l2 = ex * ex + ez * ez || 1;
      const t = Math.max(
        0,
        Math.min(1, ((c.x - ax) * ex + (c.z - az) * ez) / l2),
      );
      const d = Math.hypot(ax + ex * t - c.x, az + ez * t - c.z);
      const y = road.ys[k] + (road.ys[k + 1] - road.ys[k]) * t;
      const along = Math.abs((ex * c.dx + ez * c.dz) / Math.sqrt(l2));
      if (Math.abs(y - c.y) > 0.6 || along < 0.8) continue;
      if (!best || d < best.d)
        best = {
          road,
          s:
            road.distances[k] + (road.distances[k + 1] - road.distances[k]) * t,
          d,
        };
    }
  return best && best.d < 2 ? best : null;
}

/** A road's centreline at arc length s: its point and height */
function roadPoint(road: RoadSegment, s: number) {
  const n = road.xs.length;
  const d = Math.max(0, Math.min(road.length, s));
  let k = 0;
  while (k < n - 2 && road.distances[k + 1] < d) k += 1;
  const t = Math.min(
    1,
    Math.max(
      0,
      (d - road.distances[k]) /
        (road.distances[k + 1] - road.distances[k] || 1),
    ),
  );
  return {
    x: road.xs[k] + (road.xs[k + 1] - road.xs[k]) * t,
    y: road.ys[k] + (road.ys[k + 1] - road.ys[k]) * t,
    z: road.zs[k] + (road.zs[k + 1] - road.zs[k]) * t,
  };
}

/**
 * Lays a model built straight along x (its deck at y = 0 under the road)
 * along the road itself from arc length s: each point goes as far along
 * the road as it was along x, as far across as it was across, and rises
 * and falls with the road. A bridge on a bend or a slope stays under its
 * road, its parapets on the road's edges, never out over the verge
 */
function bendAlong(
  source: THREE.BufferGeometry,
  road: RoadSegment,
  s: number,
): THREE.BufferGeometry {
  // Long faces cut short first: bent at their corners only, a 20 m deck
  // would stay straight above a road dipping to the stream
  const geometry = subdivideAlongX(source, 1.5);
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i += 1) {
    const u = position.getX(i);
    const p = roadPoint(road, s + u);
    // The heading from a few metres either side: smooth over the samples
    const a = roadPoint(road, s + u - 3);
    const b = roadPoint(road, s + u + 3);
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const tx = (b.x - a.x) / l;
    const tz = (b.z - a.z) / l;
    const v = position.getZ(i);
    position.setXYZ(i, p.x - tz * v, p.y + position.getY(i), p.z + tx * v);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return geometry;
}

/**
 * The same surface in triangles no longer than `step` m along x: each
 * triangle split at the middle of its longest edge, every attribute
 * interpolated, until short enough
 */
function subdivideAlongX(
  source: THREE.BufferGeometry,
  step: number,
): THREE.BufferGeometry {
  const flat = source.index ? source.toNonIndexed() : source;
  const names = Object.keys(flat.attributes);
  const attributes = names.map((name) => flat.getAttribute(name));
  const position = names.indexOf('position');
  const out: number[][] = names.map(() => []);
  type Vertex = number[][];
  const vertex = (i: number): Vertex =>
    attributes.map((a) =>
      Array.from({ length: a.itemSize }, (_, c) => a.getComponent(i, c)),
    );
  const xOf = (v: Vertex) => v[position][0];
  const mid = (a: Vertex, b: Vertex): Vertex =>
    a.map((values, k) => values.map((x, c) => (x + b[k][c]) / 2));
  const emit = (a: Vertex, b: Vertex, c: Vertex) => {
    const ab = Math.abs(xOf(a) - xOf(b));
    const bc = Math.abs(xOf(b) - xOf(c));
    const ca = Math.abs(xOf(c) - xOf(a));
    const longest = Math.max(ab, bc, ca);
    if (longest <= step) {
      for (const v of [a, b, c])
        v.forEach((values, k) => out[k].push(...values));
    } else if (longest === ab) {
      const m = mid(a, b);
      emit(a, m, c);
      emit(m, b, c);
    } else if (longest === bc) {
      const m = mid(b, c);
      emit(a, b, m);
      emit(a, m, c);
    } else {
      const m = mid(c, a);
      emit(a, b, m);
      emit(m, b, c);
    }
  };
  const count = flat.getAttribute('position').count;
  for (let i = 0; i + 2 < count; i += 3)
    emit(vertex(i), vertex(i + 1), vertex(i + 2));
  const result = new THREE.BufferGeometry();
  names.forEach((name, k) =>
    result.setAttribute(
      name,
      new THREE.Float32BufferAttribute(out[k], attributes[k].itemSize),
    ),
  );
  return result;
}

/**
 * Every built model, by name, as the island builds them: the catalogue
 * shows these very functions, so a change here shows in both.
 */
export const STRUCTURE_MODELS: Record<
  string,
  { family: string; build: () => THREE.Object3D; far?: () => THREE.Object3D }
> = {
  ...Object.fromEntries(
    Array.from({ length: HOUSE_VARIANTS }, (_, v) => [
      `House_${v}`,
      {
        family: 'houses',
        build: () => new THREE.Mesh(house(900 + v), structureMaterial()),
        far: () => new THREE.Mesh(houseFar(900 + v), structureMaterial()),
      },
    ]),
  ),
  Lighthouse: {
    family: 'landmarks',
    build: () => new THREE.Mesh(lighthouse(), structureMaterial()),
  },
  ...Object.fromEntries(
    Array.from({ length: 7 }, (_, i) => [
      `Boat_${i}`,
      {
        family: 'harbour',
        build: () => new THREE.Mesh(boat(70 + i), structureMaterial()),
      },
    ]),
  ),
  Quay: {
    family: 'harbour',
    build: () => new THREE.Mesh(quay(40), structureMaterial()),
  },
  Arch: {
    family: 'roadside',
    build: () => raceArch(ROAD_HALF_WIDTH * 2 + 3, 'kom'),
  },
  ArchSprint: {
    family: 'roadside',
    build: () => raceArch(ROAD_HALF_WIDTH * 2 + 3, 'sprint'),
  },
  ArchStart: {
    family: 'roadside',
    build: () => raceArch(ROAD_HALF_WIDTH * 2 + 3, 'start'),
  },
  ColSign: { family: 'roadside', build: () => colSign('Col du Pic', 660) },
  KmStone: {
    family: 'roadside',
    build: () => new THREE.Mesh(kmStone(), structureMaterial()),
  },
};

/** Instances of one geometry at many places */
function instanced(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  placements: {
    x: number;
    y: number;
    z: number;
    rotation: number;
    scale?: number;
  }[],
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(
    geometry,
    material,
    Math.max(1, placements.length),
  );
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  placements.forEach((p, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.rotation);
    const s = p.scale ?? 1;
    mesh.setMatrixAt(
      i,
      m.compose(
        new THREE.Vector3(p.x, p.y, p.z),
        q,
        new THREE.Vector3(s, s, s),
      ),
    );
  });
  mesh.count = placements.length;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

/** Where a road heads at sample k, as a unit vector */
/**
 * A mole run out to sea from the shore nearest (x, z), its light at the
 * end, boats moored along its lee side, bows out
 */
function harbourMole(
  group: THREE.Group,
  ground: Ground,
  x: number,
  z: number,
  length: number,
  boats: number,
  colour: Parameters<typeof harbourLight>[0],
  material: THREE.Material,
  seed = 0,
) {
  const shore = ground.nearestShore(x, z);
  if (!shore) return;
  const { dx, dz } = shore;
  const mole = new THREE.Mesh(quay(length), material);
  // Its root on the beach, its end out in the water
  mole.position.set(
    shore.x + dx * (length / 2 - 12),
    0,
    shore.z + dz * (length / 2 - 12),
  );
  mole.rotation.y = Math.atan2(dx, dz);
  mole.receiveShadow = true;
  mole.castShadow = true;
  group.add(mole);
  const light = new THREE.Mesh(harbourLight(colour), material);
  light.position.set(
    shore.x + dx * (length - 16),
    1.15,
    shore.z + dz * (length - 16),
  );
  light.castShadow = true;
  group.add(light);
  const side = { x: -dz, z: dx };
  const spacing = (length - 30) / boats;
  for (let i = 0; i < boats; i += 1) {
    const along = 22 + i * spacing;
    group.add(
      instanced(boat(70 + seed * 10 + i), material, [
        {
          x: shore.x + dx * along + side.x * 10,
          y: -0.25,
          z: shore.z + dz * along + side.z * 10,
          rotation: Math.atan2(-dz, dx) + (i % 2 ? 0.08 : -0.06),
        },
      ]),
    );
  }
}

/**
 * A point `metres` from a node along one of its roads, and the heading
 * there towards the node. `climb`: the road that rises most over its last
 * 2 km into the node, the one the riders come up; else the first leaving it
 */
export function offNode(
  roads: RoadSegment[],
  node: string,
  metres: number,
  climb: boolean,
) {
  const ends = roads.flatMap((road) => [
    ...(road.edge.from === node ? [{ road, atEnd: false }] : []),
    ...(road.edge.to === node ? [{ road, atEnd: true }] : []),
  ]);
  if (!ends.length) return null;
  const rise = ({ road, atEnd }: (typeof ends)[number]) => {
    const n = road.xs.length;
    const top = atEnd ? road.ys[n - 1] : road.ys[0];
    const s = atEnd ? road.length - 2000 : 2000;
    const k = road.distances.findIndex((d) => d >= s);
    return top - road.ys[k < 0 ? (atEnd ? 0 : n - 1) : k];
  };
  const { road, atEnd } = climb
    ? ends.reduce((a, b) => (rise(b) > rise(a) ? b : a))
    : ends[0];
  const target = atEnd ? road.length - metres : metres;
  const k = Math.max(
    1,
    Math.min(
      road.xs.length - 2,
      road.distances.findIndex((d) => d >= target),
    ),
  );
  const [hx, hz] = heading(road, k);
  // Towards the node: along the road drawn into it, against one drawn out
  const sense = atEnd ? 1 : -1;
  return {
    x: road.xs[k],
    y: road.ys[k],
    z: road.zs[k],
    tx: hx * sense,
    tz: hz * sense,
  };
}

function heading(road: RoadSegment, k: number): [number, number] {
  const a = Math.max(0, k - 1);
  const b = Math.min(road.xs.length - 1, k + 1);
  const dx = road.xs[b] - road.xs[a];
  const dz = road.zs[b] - road.zs[a];
  const l = Math.hypot(dx, dz) || 1;
  return [dx / l, dz / l];
}

/**
 * Stone parapets on the mountain roads, on the side that drops away: a low
 * wall where falling off would be a long way down, as on every Alpine road.
 */
function parapets(
  ground: Ground,
  roads: RoadSegment[],
  material: THREE.Material,
): THREE.Mesh {
  const positions: number[] = [];
  const colours: number[] = [];
  const grains: number[] = [];
  const offset = ROAD_HALF_WIDTH + 1.25;
  for (const road of roads) {
    if (road.edge.profile !== 'graded') continue;
    for (const side of [1, -1]) {
      let run: [number, number, number, number, number][] = [];
      const flush = () => {
        if (run.length < 3) {
          run = [];
          return;
        }
        // Each sample: the wall's inner foot on the verge, and the way out
        // across it (away from the road)
        const quad = (p: number[][], c: THREE.Color, shade = [1, 1, 1, 1]) => {
          const order = [0, 1, 2, 0, 2, 3];
          for (const i of order) {
            positions.push(...p[i]);
            colours.push(c.r * shade[i], c.g * shade[i], c.b * shade[i]);
            grains.push(GRAIN.stone);
          }
        };
        const top = 0.8;
        const thick = 0.45;
        for (let i = 0; i + 1 < run.length; i += 1) {
          const [ax, ay, az, aox, aoz] = run[i];
          const [bx, by, bz, box, boz] = run[i + 1];
          // A section of wall, its own shade, as walls are rebuilt in parts
          const tone = STONE.clone().lerp(
            STONE_DARK,
            0.25 + 0.5 * (((i * 2654435761) >>> 0) / 4294967296),
          );
          const out = (
            x: number,
            z: number,
            ox: number,
            oz: number,
            d: number,
          ) => [x + ox * d, z + oz * d] as const;
          const [aOx, aOz] = out(ax, az, aox, aoz, thick);
          const [bOx, bOz] = out(bx, bz, box, boz, thick);
          // Dirt and lichen darken the foot: the wall stands in the ground
          const foot = [0.72, 0.72, 1, 1];
          // The face to the road
          quad(
            [
              [ax, ay - 0.6, az],
              [bx, by - 0.6, bz],
              [bx, by + top, bz],
              [ax, ay + top, az],
            ],
            tone,
            foot,
          );
          // The face to the drop, deeper into the ground
          quad(
            [
              [bOx, by - 2.5, bOz],
              [aOx, ay - 2.5, aOz],
              [aOx, ay + top, aOz],
              [bOx, by + top, bOz],
            ],
            tone.clone().multiplyScalar(0.9),
            foot,
          );
          // The coping: a lighter slab, a little proud of both faces
          const [aIx, aIz] = out(ax, az, aox, aoz, -0.06);
          const [bIx, bIz] = out(bx, bz, box, boz, -0.06);
          const [aPx, aPz] = out(ax, az, aox, aoz, thick + 0.06);
          const [bPx, bPz] = out(bx, bz, box, boz, thick + 0.06);
          const cap = top + 0.12;
          quad(
            [
              [aIx, ay + cap, aIz],
              [bIx, by + cap, bIz],
              [bPx, by + cap, bPz],
              [aPx, ay + cap, aPz],
            ],
            STONE,
          );
          quad(
            [
              [aIx, ay + top, aIz],
              [bIx, by + top, bIz],
              [bIx, by + cap, bIz],
              [aIx, ay + cap, aIz],
            ],
            STONE,
          );
          quad(
            [
              [bPx, by + top, bPz],
              [aPx, ay + top, aPz],
              [aPx, ay + cap, aPz],
              [bPx, by + cap, bPz],
            ],
            STONE,
          );
        }
        run = [];
      };
      for (let k = 0; k < road.xs.length; k += 2) {
        const [tx, tz] = heading(road, k);
        const x = road.xs[k] - tz * side * offset;
        const z = road.zs[k] + tx * side * offset;
        const drop =
          road.ys[k] -
          ground.height(
            road.xs[k] - tz * side * (offset + 6),
            road.zs[k] + tx * side * (offset + 6),
          );
        if (drop > 2.5) run.push([x, road.ys[k], z, -tz * side, tx * side]);
        else flush();
      }
      flush();
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array(positions), 3),
  );
  geometry.setAttribute(
    'color',
    new THREE.BufferAttribute(new Float32Array(colours), 3),
  );
  geometry.setAttribute(
    'grain',
    new THREE.BufferAttribute(new Float32Array(grains), 1),
  );
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.name = 'parapets';
  return mesh;
}

export function buildStructures(
  ground: Ground,
  roads: RoadSegment[],
  nodeAt: (node: PlanNode) => [number, number],
): THREE.Object3D {
  const group = new THREE.Group();
  group.name = 'structures';
  const material = structureMaterial();
  group.add(parapets(ground, roads, material));

  // Kilometre stones up the climbs
  const stone = kmStone();
  const stones: { x: number; y: number; z: number; rotation: number }[] = [];
  for (const road of roads) {
    if (road.edge.profile !== 'graded') continue;
    for (let km = 500; km < road.length; km += 1000) {
      const k = road.distances.findIndex((d) => d >= km);
      if (k < 0) continue;
      const [tx, tz] = heading(road, k);
      const x = road.xs[k] + tz * (ROAD_HALF_WIDTH + 0.9);
      const z = road.zs[k] - tx * (ROAD_HALF_WIDTH + 0.9);
      stones.push({
        x,
        y: ground.height(x, z),
        z,
        rotation: Math.atan2(tx, tz),
      });
    }
  }
  if (stones.length) group.add(instanced(stone, material, stones));

  // Sprints on the flat: an arch at the end of a long, level straight
  for (const at of sprintArches(roads)) {
    const arch = raceArch(ROAD_HALF_WIDTH * 2 + 3, 'sprint');
    arch.position.set(at.x, at.y, at.z);
    arch.rotation.y = at.rotation;
    arch.traverse((child) => {
      child.castShadow = true;
    });
    group.add(arch);
  }

  for (const node of NODES) {
    const [x, z] = nodeAt(node);
    if (node.place === 'col') {
      // The plan's altitude, or the road's where the plan gives none
      const altitude = Math.round(
        node.height ?? ground.nearestRoad(x, z)?.height ?? ground.height(x, z),
      );
      // The KOM's arch across the climb, clear of the junction at the top,
      // the col's sign on the verge beside it
      const at = offNode(roads, node.id, 34, true);
      if (at) {
        const top = raceArch(ROAD_HALF_WIDTH * 2 + 3, 'kom');
        top.position.set(at.x, at.y, at.z);
        top.rotation.y = Math.atan2(at.tx, at.tz);
        group.add(top);
        const sx = at.x + at.tz * (ROAD_HALF_WIDTH + 4) - at.tx * 6;
        const sz = at.z - at.tx * (ROAD_HALF_WIDTH + 4) - at.tz * 6;
        const sign = colSign(PLACE_NAMES[node.id] ?? node.id, altitude);
        sign.position.set(sx, ground.height(sx, sz), sz);
        sign.rotation.y = Math.atan2(at.tx, at.tz) + Math.PI;
        group.add(sign);
      }
    }
    if (node.place === 'lighthouse') {
      const mesh = new THREE.Mesh(lighthouse(), material);
      mesh.position.set(x + 40, ground.height(x + 40, z), z + 10);
      mesh.castShadow = true;
      group.add(mesh);
    }
    if (node.place === 'harbour') {
      // The start arch on the seafront, clear of the junction
      const at = offNode(roads, node.id, 40, false);
      if (at) {
        const start = raceArch(ROAD_HALF_WIDTH * 2 + 3, 'start');
        start.position.set(at.x, at.y, at.z);
        start.rotation.y = Math.atan2(at.tx, at.tz);
        group.add(start);
      }
      // The harbour lies below the town's cliff: its mole and boats
      harbourMole(group, ground, x, z, 150, 7, 'red', material);
    }
    // A fishing port at the head of its cove: a short mole, a few boats
    if (node.place === 'cove')
      harbourMole(group, ground, x, z, 70, 4, 'green', material, 3);
  }
  return group;
}
