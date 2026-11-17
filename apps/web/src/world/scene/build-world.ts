import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import { PALETTE } from './palette';
import { rng } from './random';
import { PATH_SAMPLE_M, type RoutePath, poseAt } from './route-path';
import type { Prop, PropKind } from './scenery';
import { ROAD_HALF_WIDTH, type Terrain } from './terrain';

const color = new THREE.Color();

/** Flat-shaded terrain: one colour per facet, from height, slope and road */
export function terrainMesh(terrain: Terrain, seed: number): THREE.Mesh {
  const { cells, size, heights } = terrain;
  const row = cells + 1;
  const cell = size / cells;
  const half = size / 2;
  const positions = new Float32Array(cells * cells * 6 * 3);
  const colors = new Float32Array(cells * cells * 6 * 3);
  const random = rng(seed + 11);
  const range = terrain.maxHeight - terrain.waterLevel || 1;
  let p = 0;
  const vertex = (ix: number, iz: number) => {
    positions[p] = -half + ix * cell;
    positions[p + 1] = heights[iz * row + ix];
    positions[p + 2] = -half + iz * cell;
    p += 3;
  };
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let iz = 0; iz < cells; iz += 1)
    for (let ix = 0; ix < cells; ix += 1) {
      // Alternate the diagonal: no visible stripes across the land
      const flip = (ix + iz) % 2 === 0;
      const tris: [number, number][][] = flip
        ? [
            [
              [ix, iz],
              [ix, iz + 1],
              [ix + 1, iz],
            ],
            [
              [ix + 1, iz],
              [ix, iz + 1],
              [ix + 1, iz + 1],
            ],
          ]
        : [
            [
              [ix, iz],
              [ix, iz + 1],
              [ix + 1, iz + 1],
            ],
            [
              [ix, iz],
              [ix + 1, iz + 1],
              [ix + 1, iz],
            ],
          ];
      for (const tri of tris) {
        const start = p;
        for (const [vx, vz] of tri) vertex(vx, vz);
        a.fromArray(positions, start);
        b.fromArray(positions, start + 3);
        c.fromArray(positions, start + 6);
        const normalY = new THREE.Vector3()
          .crossVectors(b.clone().sub(a), c.clone().sub(a))
          .normalize().y;
        const height = (a.y + b.y + c.y) / 3;
        const altitude = (height - terrain.waterLevel) / range;
        const slope = 1 - Math.abs(normalY);
        let hex: number;
        if (height < terrain.waterLevel + 1.2) hex = PALETTE.sand;
        else if (altitude > 0.82 && slope < 0.25) hex = PALETTE.snow;
        else if (slope > 0.32)
          hex = random() < 0.5 ? PALETTE.rock : PALETTE.rockDark;
        else if (altitude > 0.6) hex = PALETTE.meadow;
        else hex = PALETTE.grass[Math.floor(random() * PALETTE.grass.length)];
        color.setHex(hex);
        for (let v = 0; v < 3; v += 1) color.toArray(colors, start + v * 3);
      }
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return new THREE.Mesh(
    geometry,
    new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
  );
}

/**
 * A strip along the route between two edges, each `offset` metres off its
 * centre (positive: right of travel) and `dy` above the road.
 */
function strip(
  path: RoutePath,
  left: { offset: number; dy: number },
  right: { offset: number; dy: number },
  dash?: { on: number; every: number },
): THREE.BufferGeometry {
  const positions: number[] = [];
  const step = 4;
  const point = (d: number, edge: { offset: number; dy: number }) => {
    const pose = poseAt(path, d);
    // Right of travel: forward × up = (-dz, dx)
    return [
      pose.x - pose.dz * edge.offset,
      pose.y + edge.dy,
      pose.z + pose.dx * edge.offset,
    ];
  };
  for (let d = 0; d < path.length; d += dash ? dash.every : step) {
    const end = Math.min(path.length, d + (dash ? dash.on : step));
    const a = point(d, left);
    const b = point(d, right);
    const c = point(end, left);
    const e = point(end, right);
    // Normal right × forward: facing up for a flat strip
    positions.push(...a, ...b, ...c, ...b, ...e, ...c);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.computeVertexNormals();
  return geometry;
}

/** Height of the road surface above the profile, m */
const ROAD_LIFT = 0.25;

export function roadMeshes(path: RoutePath): THREE.Object3D {
  const group = new THREE.Group();
  const asphalt = new THREE.MeshLambertMaterial({ color: PALETTE.asphalt });
  const paint = new THREE.MeshLambertMaterial({ color: PALETTE.roadLine });
  const earth = new THREE.MeshLambertMaterial({
    color: PALETTE.verge,
    side: THREE.DoubleSide,
  });
  const H = ROAD_HALF_WIDTH;
  const at = (offset: number, dy = ROAD_LIFT) => ({ offset, dy });
  group.add(
    new THREE.Mesh(strip(path, at(-H), at(H)), asphalt),
    // Embankments down to below the ground: no gap under the road edge,
    // whatever the ground does between two facets
    new THREE.Mesh(strip(path, at(-H - 5, -2.5), at(-H)), earth),
    new THREE.Mesh(strip(path, at(H), at(H + 5, -2.5)), earth),
    new THREE.Mesh(strip(path, at(-H + 0.25, 0.27), at(-H + 0.4, 0.27)), paint),
    new THREE.Mesh(strip(path, at(H - 0.4, 0.27), at(H - 0.25, 0.27)), paint),
    new THREE.Mesh(
      strip(path, at(-0.08, 0.27), at(0.08, 0.27), { on: 3, every: 9 }),
      paint,
    ),
  );
  return group;
}

export function waterMesh(terrain: Terrain): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(terrain.size, terrain.size);
  geometry.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshLambertMaterial({ color: PALETTE.water }),
  );
  mesh.position.y = terrain.waterLevel;
  return mesh;
}

function painted(geometry: THREE.BufferGeometry, hex: number) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  color.setHex(hex);
  const colors = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < g.attributes.position.count; i += 1)
    color.toArray(colors, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.deleteAttribute('uv');
  return g;
}

function propGeometry(kind: PropKind): THREE.BufferGeometry {
  if (kind === 'pine') {
    const trunk = new THREE.CylinderGeometry(0.25, 0.35, 2, 5).translate(
      0,
      1,
      0,
    );
    const low = new THREE.ConeGeometry(2.3, 4.2, 7).translate(0, 3.6, 0);
    const high = new THREE.ConeGeometry(1.6, 3.4, 7).translate(0, 6, 0);
    return mergeGeometries([
      painted(trunk, PALETTE.trunk),
      painted(low, PALETTE.pine),
      painted(high, PALETTE.pine),
    ]);
  }
  if (kind === 'broadleaf') {
    const trunk = new THREE.CylinderGeometry(0.3, 0.4, 2.6, 5).translate(
      0,
      1.3,
      0,
    );
    const crown = new THREE.IcosahedronGeometry(2.6, 0).translate(0, 4.4, 0);
    return mergeGeometries([
      painted(trunk, PALETTE.trunk),
      painted(crown, PALETTE.broadleaf),
    ]);
  }
  return painted(
    new THREE.DodecahedronGeometry(1.1, 0)
      .scale(1.3, 0.75, 1)
      .translate(0, 0.3, 0),
    PALETTE.rock,
  );
}

/** One instanced draw per kind of prop */
export function sceneryMeshes(props: Prop[]): THREE.Object3D {
  const group = new THREE.Group();
  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    flatShading: true,
  });
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (const kind of ['pine', 'broadleaf', 'rock'] as PropKind[]) {
    const list = props.filter((prop) => prop.kind === kind);
    if (!list.length) continue;
    const mesh = new THREE.InstancedMesh(
      propGeometry(kind),
      material,
      list.length,
    );
    list.forEach((prop, i) => {
      quaternion.setFromAxisAngle(up, prop.rotation);
      matrix.compose(
        new THREE.Vector3(prop.x, prop.y - 0.2, prop.z),
        quaternion,
        new THREE.Vector3(
          prop.scale,
          prop.scale * (0.9 + prop.tint * 0.3),
          prop.scale,
        ),
      );
      mesh.setMatrixAt(i, matrix);
      // Shade variation: no two trees quite the same green
      color.setScalar(0.82 + prop.tint * 0.3);
      mesh.setColorAt(i, color);
    });
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}

/** A dome from the zenith colour to the horizon's, which the fog matches */
export function skyDome(radius: number): THREE.Mesh {
  const geometry = new THREE.SphereGeometry(radius, 24, 12);
  const top = new THREE.Color(PALETTE.skyTop);
  const horizon = new THREE.Color(PALETTE.skyHorizon);
  const colors = new Float32Array(geometry.attributes.position.count * 3);
  for (let i = 0; i < geometry.attributes.position.count; i += 1) {
    const y = geometry.attributes.position.getY(i) / radius;
    color.copy(horizon).lerp(top, Math.min(1, Math.max(0, y * 1.6)));
    color.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    }),
  );
}

export const ROAD_SAMPLE_M = PATH_SAMPLE_M;
