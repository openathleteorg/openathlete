import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import { rng } from '../../scene/random';
import type { Ground } from '../ground';
import { HOUSE_VARIANTS, type HousePlacement } from '../places';
import { NODES, type PlanNode } from '../plan';
import { ROAD_HALF_WIDTH, type RoadSegment } from '../roads';

/**
 * The island's built things, generated in the same low-poly language as its
 * plants: Mediterranean houses (lime-washed walls, terracotta roofs, painted
 * shutters), a lighthouse, a quay with boats, stone parapets along the
 * mountain roads, kilometre stones, col signs, the start arch in the logo's
 * four colours.
 */

const srgb = (hex: number) =>
  new THREE.Color().setHex(hex, THREE.SRGBColorSpace);
const WALLS = [0xf3ede0, 0xefe2c8, 0xf2d9b0, 0xe9c9a0, 0xf6f1ea, 0xdfe6ea].map(
  srgb,
);
const ROOFS = [0xc8643c, 0xb85a36, 0xd27848, 0xa9523a].map(srgb);
const SHUTTERS = [0x3f7fa8, 0x4f8f6a, 0x6aa3b8, 0x8a5a9c, 0x2f6f8f].map(srgb);
const STONE = srgb(0xd8ccb2);
const STONE_DARK = srgb(0xb3a68c);
const DARK = srgb(0x2c2a33);

/** A box, coloured, at a place: the brick of everything below */
function box(
  w: number,
  h: number,
  d: number,
  colour: THREE.Color,
  x = 0,
  y = 0,
  z = 0,
  ry = 0,
): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  geometry.rotateY(ry);
  geometry.translate(x, y + h / 2, z);
  return colour3(geometry, colour);
}

function colour3(
  geometry: THREE.BufferGeometry,
  colour: THREE.Color,
  shade = 0,
) {
  const count = geometry.getAttribute('position').count;
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const c = colour.clone().multiplyScalar(1 - shade * ((i / 3) % 2));
    colours.set([c.r, c.g, c.b], i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  if (!geometry.getAttribute('uv'))
    geometry.setAttribute(
      'uv',
      new THREE.BufferAttribute(new Float32Array(count * 2), 2),
    );
  return geometry;
}

/** A gabled roof over a w × d footprint, its ridge along x */
function gable(
  w: number,
  d: number,
  rise: number,
  colour: THREE.Color,
  y: number,
  wall: THREE.Color = WALLS[0],
) {
  const o = 0.35;
  const x0 = -w / 2 - o;
  const x1 = w / 2 + o;
  const z0 = -d / 2 - o;
  const z1 = d / 2 + o;
  const top = y + rise;
  const v = [
    // slopes
    [x0, y, z1],
    [x1, y, z1],
    [x1, top, 0],
    [x0, y, z1],
    [x1, top, 0],
    [x0, top, 0],
    [x1, y, z0],
    [x0, y, z0],
    [x0, top, 0],
    [x1, y, z0],
    [x0, top, 0],
    [x1, top, 0],
    // gable ends
    [x0 + o, y, z0 + o],
    [x0 + o, y, z1 - o],
    [x0 + o, top, 0],
    [x1 - o, y, z1 - o],
    [x1 - o, y, z0 + o],
    [x1 - o, top, 0],
  ].flat();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array(v), 3),
  );
  geometry.computeVertexNormals();
  // The gable ends are wall, the slopes tile
  const colours = new Float32Array(v.length);
  for (let i = 0; i < v.length / 3; i += 1) {
    const c = i < 12 ? colour : wall;
    colours.set([c.r, c.g, c.b], i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geometry.setAttribute(
    'uv',
    new THREE.BufferAttribute(new Float32Array((v.length / 3) * 2), 2),
  );
  return geometry;
}

/** A house: walls, a tiled roof, windows with shutters, a door, maybe a chimney */
function house(seed: number): THREE.BufferGeometry {
  const random = rng(seed);
  const w = 7 + random() * 6;
  const d = 6 + random() * 3;
  const floors = random() < 0.35 ? 1 : random() < 0.8 ? 2 : 3;
  const h = floors * 3 + 0.4;
  const wall = WALLS[Math.floor(random() * WALLS.length)];
  const roof = ROOFS[Math.floor(random() * ROOFS.length)];
  const shutter = SHUTTERS[Math.floor(random() * SHUTTERS.length)];
  // Walls sink a metre: houses sit on slopes without floating
  const parts = [box(w, h + 1, d, wall, 0, -1, 0)];
  // A stone plinth and a cornice under the eaves: the walls read as built
  parts.push(box(w + 0.12, 0.7, d + 0.12, STONE_DARK, 0, -0.2, 0));
  parts.push(
    box(
      w + 0.3,
      0.22,
      d + 0.3,
      wall.clone().multiplyScalar(0.92),
      0,
      h - 0.1,
      0,
    ),
  );
  parts.push(gable(w, d, 1.9 + random() * 0.9, roof, h, wall));
  // Windows on the long faces, a door on the front
  const columns = Math.max(2, Math.floor(w / 2.6));
  for (let f = 0; f < floors; f += 1)
    for (let c = 0; c < columns; c += 1) {
      const x = -w / 2 + ((c + 0.5) * w) / columns;
      const y = f * 3 + 1.1;
      for (const side of [1, -1]) {
        const z = (side * d) / 2;
        if (f === 0 && side === 1 && c === Math.floor(columns / 2)) {
          parts.push(box(1.1, 2.2, 0.12, DARK, x, 0, z));
          continue;
        }
        parts.push(box(0.8, 1.2, 0.1, DARK, x, y, z));
        parts.push(box(0.35, 1.3, 0.14, shutter, x - 0.62, y - 0.05, z));
        parts.push(box(0.35, 1.3, 0.14, shutter, x + 0.62, y - 0.05, z));
      }
    }
  if (random() < 0.5)
    parts.push(box(0.7, 1.6, 0.7, wall, w * 0.25, h + 0.6, -d * 0.15));
  return mergeGeometries(parts)!;
}

function lighthouse(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const red = srgb(0xc43d33);
  const white = srgb(0xf4f1ea);
  for (let band = 0; band < 6; band += 1) {
    const r0 = 3.2 - band * 0.28;
    const r1 = 3.2 - (band + 1) * 0.28;
    const segment = new THREE.CylinderGeometry(
      r1,
      r0,
      3.6,
      12,
      1,
    ).toNonIndexed();
    segment.translate(0, band * 3.6 + 1.8, 0);
    parts.push(colour3(segment, band % 2 ? red : white));
  }
  const gallery = new THREE.CylinderGeometry(2.3, 2.3, 0.4, 12).toNonIndexed();
  gallery.translate(0, 21.8, 0);
  parts.push(colour3(gallery, DARK));
  const lantern = new THREE.CylinderGeometry(1.4, 1.4, 2.2, 8).toNonIndexed();
  lantern.translate(0, 23.1, 0);
  parts.push(colour3(lantern, srgb(0xfff0b8)));
  const cap = new THREE.ConeGeometry(1.7, 1.6, 8).toNonIndexed();
  cap.translate(0, 25, 0);
  parts.push(colour3(cap, red));
  parts.push(box(7, 3.4, 5, white, 6, 0, 0));
  parts.push(gable(7, 5, 1.4, red, 3.4).translate(6, 0, 0));
  return mergeGeometries(parts)!;
}

function boat(seed: number): THREE.BufferGeometry {
  const random = rng(seed);
  const length = 6 + random() * 4;
  const hull = colour3(
    new THREE.CylinderGeometry(1.2, 0.7, length, 6, 1).toNonIndexed(),
    SHUTTERS[Math.floor(random() * SHUTTERS.length)],
  );
  hull.rotateZ(Math.PI / 2);
  hull.scale(1, 0.6, 1);
  hull.translate(0, 0.3, 0);
  const deck = box(length * 0.8, 0.2, 1.6, srgb(0xd9c39a), 0, 0.6, 0);
  const parts = [hull, deck];
  if (random() < 0.6) {
    parts.push(box(0.15, 7, 0.15, srgb(0xe8e2d6), 0.3, 0.7, 0));
    const sail = new THREE.BufferGeometry();
    sail.setAttribute(
      'position',
      new THREE.BufferAttribute(
        new Float32Array([0.4, 1.5, 0, 0.4, 7.4, 0, 3.6, 1.5, 0]),
        3,
      ),
    );
    sail.computeVertexNormals();
    parts.push(colour3(sail, srgb(0xfaf6ee)));
  }
  return mergeGeometries(
    parts.map((p) => (p.getAttribute('uv') ? p : colour3(p, WALLS[0]))),
  )!;
}

/** The start arch: two pillars and a beam striped in the logo's four colours */
function arch(width: number): THREE.BufferGeometry {
  const echo = [0x6ec1fc, 0xd078f7, 0xff8c5c, 0x4cffa9].map(srgb);
  const night = srgb(0x0b1440);
  const white = srgb(0xf6f3ec);
  const span = width + 0.8;
  const parts = [
    box(0.8, 6.6, 0.8, white, -width / 2, 0, 0),
    box(0.8, 6.6, 0.8, white, width / 2, 0, 0),
    // The night-blue banner, the logo's echo running under it
    box(span, 1.5, 0.6, night, 0, 6.6, 0),
  ];
  echo.forEach((colour, i) =>
    parts.push(box(span, 0.22, 0.62, colour, 0, 6.38 - i * 0.22, 0)),
  );
  return mergeGeometries(parts)!;
}

/** A col's sign: the French brown board, its name and height painted on */
function colSign(name: string, height: number): THREE.Object3D {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#6b3f22';
  context.fillRect(0, 0, 512, 256);
  context.strokeStyle = '#f4ead8';
  context.lineWidth = 10;
  context.strokeRect(14, 14, 484, 228);
  context.fillStyle = '#f4ead8';
  context.textAlign = 'center';
  context.font = '600 64px system-ui, sans-serif';
  context.fillText(name, 256, 118);
  context.font = '500 52px system-ui, sans-serif';
  context.fillText(`Alt. ${height} m`, 256, 196);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const group = new THREE.Group();
  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 1.6),
    new THREE.MeshStandardMaterial({
      map: texture,
      roughness: 0.8,
      side: THREE.DoubleSide,
    }),
  );
  board.position.y = 2.6;
  group.add(board);
  const post = new THREE.Mesh(
    new THREE.BoxGeometry(0.15, 2.4, 0.15),
    new THREE.MeshStandardMaterial({ color: 0x5a3a24 }),
  );
  post.position.set(-1.2, 1.2, -0.05);
  group.add(post, post.clone().translateX(2.4));
  return group;
}

/** A kilometre stone: white with a red cap, as on French roads */
function kmStone(): THREE.BufferGeometry {
  return mergeGeometries([
    box(0.45, 0.7, 0.25, srgb(0xf2efe6)),
    box(0.47, 0.22, 0.27, srgb(0xc43d33), 0, 0.7, 0),
  ])!;
}

/**
 * Every built model, by name, as the island builds them: the catalogue
 * shows these very functions, so a change here shows in both.
 */
export const STRUCTURE_MODELS: Record<
  string,
  { family: string; build: () => THREE.Object3D }
> = {
  ...Object.fromEntries(
    Array.from({ length: HOUSE_VARIANTS }, (_, v) => [
      `House_${v}`,
      {
        family: 'houses',
        build: () => new THREE.Mesh(house(900 + v), structureMaterial()),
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
    build: () =>
      new THREE.Mesh(box(12, 3, 40, STONE, 0, -1.8, 0), structureMaterial()),
  },
  Arch: {
    family: 'roadside',
    build: () =>
      new THREE.Mesh(arch(ROAD_HALF_WIDTH * 2 + 3), structureMaterial()),
  },
  ColSign: { family: 'roadside', build: () => colSign('Col du Pic', 660) },
  KmStone: {
    family: 'roadside',
    build: () => new THREE.Mesh(kmStone(), structureMaterial()),
  },
};

export function structureMaterial() {
  return new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.85,
    metalness: 0,
    // Lit right from either side: gable ends and sails are single faces
    side: THREE.DoubleSide,
  });
}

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
  const offset = ROAD_HALF_WIDTH + 1.25;
  for (const road of roads) {
    if (road.edge.profile !== 'graded') continue;
    for (const side of [1, -1]) {
      let run: [number, number, number][] = [];
      const flush = () => {
        if (run.length < 3) {
          run = [];
          return;
        }
        for (let i = 0; i + 1 < run.length; i += 1) {
          const [ax, ay, az] = run[i];
          const [bx, by, bz] = run[i + 1];
          const top = 0.75;
          // Two faces and a top: enough for a wall seen from a bike
          const quad = (p: number[][], c: THREE.Color) => {
            for (const v of [p[0], p[1], p[2], p[0], p[2], p[3]]) {
              positions.push(...v);
              colours.push(c.r, c.g, c.b);
            }
          };
          quad(
            [
              [ax, ay - 0.6, az],
              [bx, by - 0.6, bz],
              [bx, by + top, bz],
              [ax, ay + top, az],
            ],
            STONE,
          );
          quad(
            [
              [bx, by - 0.6, bz],
              [ax, ay - 0.6, az],
              [ax, ay + top, az],
              [bx, by + top, bz],
            ],
            STONE_DARK,
          );
          quad(
            [
              [ax, ay + top, az],
              [bx, by + top, bz],
              [bx, by + top + 0.05, bz],
              [ax, ay + top + 0.05, az],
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
        if (drop > 2.5) run.push([x, road.ys[k], z]);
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
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.name = 'parapets';
  return mesh;
}

const COL_NAMES: Record<string, string> = {
  'col-ouest': "Col de l'Ouest",
  'col-pic': 'Col du Pic',
  'col-est': "Col de l'Est",
};

export function buildStructures(
  ground: Ground,
  roads: RoadSegment[],
  houses: HousePlacement[],
  nodeAt: (node: PlanNode) => [number, number],
): THREE.Object3D {
  const group = new THREE.Group();
  group.name = 'structures';
  const material = structureMaterial();

  for (let v = 0; v < HOUSE_VARIANTS; v += 1) {
    const mine = houses.filter((h) => h.variant === v);
    if (mine.length) group.add(instanced(house(900 + v), material, mine));
  }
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

  for (const node of NODES) {
    const [x, z] = nodeAt(node);
    if (node.place === 'col' && node.height !== undefined) {
      const sign = colSign(COL_NAMES[node.id] ?? node.id, node.height);
      sign.position.set(x + 8, ground.height(x + 8, z), z);
      sign.rotation.y = Math.PI * 0.15;
      group.add(sign);
      // A banner arch across the road at the top
      const top = new THREE.Mesh(arch(ROAD_HALF_WIDTH * 2 + 3), material);
      top.position.set(x, ground.height(x, z), z);
      const road =
        roads.find((r) => r.edge.to === node.id) ??
        roads.find((r) => r.edge.from === node.id);
      if (road) {
        const k = road.edge.to === node.id ? road.xs.length - 2 : 1;
        const [tx, tz] = heading(road, k);
        top.rotation.y = Math.atan2(tx, tz);
      }
      top.castShadow = true;
      group.add(top);
    }
    if (node.place === 'lighthouse') {
      const mesh = new THREE.Mesh(lighthouse(), material);
      mesh.position.set(x + 40, ground.height(x + 40, z), z + 10);
      mesh.castShadow = true;
      group.add(mesh);
    }
    if (node.place === 'harbour') {
      // The start arch on the seafront
      const road = roads.find((r) => r.edge.from === node.id);
      if (road) {
        const [tx, tz] = heading(road, 6);
        const start = new THREE.Mesh(arch(ROAD_HALF_WIDTH * 2 + 3), material);
        start.position.set(road.xs[6], road.ys[6] - 0.1, road.zs[6]);
        start.rotation.y = Math.atan2(tx, tz);
        start.castShadow = true;
        group.add(start);
      }
      // The quay: a stone mole into the sea, boats moored along it
      const quay = new THREE.Mesh(box(12, 3, 140, STONE, 0, -1.8, 0), material);
      quay.position.set(x - 120, 0, z + 150);
      quay.rotation.y = 0.35;
      quay.receiveShadow = true;
      group.add(quay);
      const boats = Array.from({ length: 7 }, (_, i) => ({
        x: x - 120 + Math.sin(0.35) * (i * 18 - 40) + 10,
        y: -0.1,
        z: z + 150 + Math.cos(0.35) * (i * 18 - 40),
        rotation: 0.35 + Math.PI / 2 + (i % 2) * 0.15,
      }));
      boats.forEach((b, i) =>
        group.add(instanced(boat(70 + i), material, [b])),
      );
    }
  }
  return group;
}
