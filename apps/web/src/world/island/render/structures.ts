import * as THREE from 'three';

import type { Ground } from '../ground';
import { HOUSE_VARIANTS, type HousePlacement } from '../places';
import { NODES, type PlanNode } from '../plan';
import { ROAD_HALF_WIDTH, type RoadSegment } from '../roads';
import type { Placement } from '../scatter';
import {
  boat,
  colSign,
  house,
  houseFar,
  inflatableArch,
  kmStone,
  lighthouse,
  quay,
  structureMaterial,
} from './buildings';
import type { NatureSet } from './kit';
import { srgb } from './shapes';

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

/** Where the houses stand, as the scatter layer takes them */
export const housePlacements = (houses: HousePlacement[]): Placement[] =>
  houses.map((h) => ({
    model: `House_${h.variant}`,
    x: h.x,
    y: h.y,
    z: h.z,
    rotation: h.rotation,
    scale: 1,
  }));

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
    build: () => inflatableArch(ROAD_HALF_WIDTH * 2 + 3, 'OpenAthlete World'),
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

  // Houses are drawn by the renderer's house layer, with their far version
  void houses;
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
      const top = inflatableArch(
        ROAD_HALF_WIDTH * 2 + 3,
        COL_NAMES[node.id] ?? node.id,
      );
      top.position.set(x, ground.height(x, z), z);
      const road =
        roads.find((r) => r.edge.to === node.id) ??
        roads.find((r) => r.edge.from === node.id);
      if (road) {
        const k = road.edge.to === node.id ? road.xs.length - 2 : 1;
        const [tx, tz] = heading(road, k);
        top.rotation.y = Math.atan2(tx, tz);
      }
      top.traverse((child) => {
        child.castShadow = true;
      });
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
        const start = inflatableArch(
          ROAD_HALF_WIDTH * 2 + 3,
          'OpenAthlete World',
        );
        start.position.set(road.xs[6], road.ys[6] - 0.1, road.zs[6]);
        start.rotation.y = Math.atan2(tx, tz);
        start.traverse((child) => {
          child.castShadow = true;
        });
        group.add(start);
      }
      // The quay: a stone mole into the sea, boats moored along it
      const mole = new THREE.Mesh(quay(140), material);
      mole.position.set(x - 120, 0, z + 150);
      mole.rotation.y = 0.35;
      mole.receiveShadow = true;
      mole.castShadow = true;
      group.add(mole);
      const boats = Array.from({ length: 7 }, (_, i) => ({
        x: x - 120 + Math.sin(0.35) * (i * 18 - 40) + 10,
        y: -0.25,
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
