import * as THREE from 'three';

import { rng, smoothstep } from '../../scene/random';
import type { Ground } from '../ground';
import { CROP, type Land } from '../land';
import { withAtmosphere } from './atmosphere';
import { NOISE_GLSL, islandUniforms } from './shared';
import { groundColour } from './terrain-mesh';

/**
 * The grass as a carpet, the way stylised games draw it: thousands of
 * small blades, instanced by patches around the camera.
 * - Each blade's foot takes the colour of the ground it grows from, and
 *   it lightens and warms to its tip: no line where the grass meets the
 *   ground.
 * - Its normal is the ground's (straight up), not the blade's: the grass
 *   is lit as the ground is, a soft field rather than a thousand glinting
 *   facets.
 * - The wind runs over it in gusts, the tips moving most.
 * - Towards the edge of its reach it shrinks into the ground: nothing pops.
 */

/** The carpet reaches this far from the camera, m */
export const FIELD_RADIUS = 52;
/** A patch's side, m, and its blades */
const PATCH = 0.9;
const BLADES = 44;
/** Tiles of patches, made once each and kept while near */
const TILE = 16;
/** Room for this many patches */
const CAPACITY = 16000;

/** The patch: blades of three triangles each, their feet within the square */
function patchGeometry(): THREE.BufferGeometry {
  const random = rng(4242);
  const positions: number[] = [];
  const tips: number[] = [];
  for (let b = 0; b < BLADES; b += 1) {
    const x = (random() - 0.5) * PATCH;
    const z = (random() - 0.5) * PATCH;
    const height = 0.6 + random() * 0.5;
    const width = 0.018 + random() * 0.014;
    const turn = random() * Math.PI * 2;
    const lean = (0.15 + random() * 0.25) * height;
    const cx = Math.cos(turn);
    const sz = Math.sin(turn);
    // Across the blade, and the way it leans
    const ax = -sz * width;
    const az = cx * width;
    const at = (t: number, side: number): [number, number, number] => {
      const bend = lean * t * t;
      const w = 1 - t * 0.85;
      return [
        x + cx * bend + ax * side * w,
        height * t,
        z + sz * bend + az * side * w,
      ];
    };
    const p0 = at(0, -1);
    const p1 = at(0, 1);
    const p2 = at(0.55, -1);
    const p3 = at(0.55, 1);
    const p4 = at(1, 0);
    for (const [p, t] of [
      [p0, 0],
      [p1, 0],
      [p2, 0.55],
      [p1, 0],
      [p3, 0.55],
      [p2, 0.55],
      [p2, 0.55],
      [p3, 0.55],
      [p4, 1],
    ] as [[number, number, number], number][]) {
      positions.push(...p);
      tips.push(t);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('tip', new THREE.Float32BufferAttribute(tips, 1));
  // Lit as the ground: every normal straight up
  const normals = new Float32Array(positions.length);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return geometry;
}

export interface Patch {
  x: number;
  y: number;
  z: number;
  turn: number;
  /** Its blades' height, m (the geometry's are about a metre) */
  height: number;
  r: number;
  g: number;
  b: number;
}

/**
 * The patches of one tile: on open grass only (not the roads, the water,
 * the squares, the fields of crops, the bare rock), thinner under the trees
 * and in the scrub, the ground's colour sampled every 4 m
 */
export function grassTile(
  ground: Ground,
  land: Land,
  tx: number,
  tz: number,
): Patch[] {
  const random = rng(((tx * 73856093) ^ (tz * 19349663) ^ 0x2545f491) >>> 0);
  const out: Patch[] = [];
  const colour = new THREE.Color();
  const x0 = tx * TILE;
  const z0 = tz * TILE;
  // The ground's colour and how grassy it is, on a 4 m grid
  const grid = 4;
  const cells: { colour: THREE.Color; grass: number; height: number }[] = [];
  for (let j = 0; j < TILE / grid; j += 1)
    for (let i = 0; i < TILE / grid; i += 1) {
      const x = x0 + (i + 0.5) * grid;
      const z = z0 + (j + 0.5) * grid;
      const probe = ground.probe(x, z);
      const h = probe.height;
      const slope = land.slope(x, z);
      const cover = land.cover(x, z, h, slope);
      const jitter = Math.abs(
        (Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1,
      );
      groundColour(colour, h, 0.5, cover, land.hollow(x, z), jitter);
      colour.multiplyScalar(0.62 + 0.38 * land.openness(x, z) ** 1.5);
      const grass =
        (1 - cover.wood * 0.75) *
        (1 - cover.scrub * 0.6) *
        (1 - cover.sand) *
        (1 - cover.rock) *
        (1 - smoothstep(0.55, 0.8, slope)) *
        (1 - cover.alpine * 0.4) *
        // Short and dry on the high pastures
        1;
      cells.push({
        colour: colour.clone(),
        grass,
        height: 0.16 + 0.1 * (1 - cover.alpine) + cover.moisture * 0.06,
      });
    }
  const step = PATCH * 0.95;
  for (let z = 0; z < TILE; z += step)
    for (let x = 0; x < TILE; x += step) {
      const px = x0 + x + (random() - 0.5) * step * 0.6;
      const pz = z0 + z + (random() - 0.5) * step * 0.6;
      // The grid cell under it (a patch nudged past the tile's edge takes
      // the edge's)
      const across = TILE / grid;
      const ci = Math.max(
        0,
        Math.min(across - 1, Math.floor((px - x0) / grid)),
      );
      const cj = Math.max(
        0,
        Math.min(across - 1, Math.floor((pz - z0) / grid)),
      );
      const cell = cells[cj * across + ci];
      if (random() > cell.grass) continue;
      const { height: h, road, stream } = ground.probe(px, pz);
      // Up to the shoulder's edge, the blades leaning over it
      if (h < 1.5 || road < 4.25) continue;
      if (stream && stream.distance < stream.width / 2 + 2.6) continue;
      if (ground.onPad(px, pz, 0.4)) continue;
      // In a village the streets and yards are kept
      if (land.villageReach(px, pz) < 0.85 && road < 13) continue;
      const crop = land.cropAt(px, pz, road, stream);
      if (
        crop.crop !== CROP.none &&
        crop.crop !== CROP.pasture &&
        crop.edge > 1.5
      )
        continue;
      out.push({
        x: px,
        y: h - 0.02,
        z: pz,
        turn: random() * Math.PI * 2,
        height: cell.height * (0.8 + random() * 0.4),
        r: cell.colour.r,
        g: cell.colour.g,
        b: cell.colour.b,
      });
    }
  return out;
}

function grassMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.95,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    withAtmosphere(shader);
    shader.uniforms.uTime = islandUniforms.uTime;
    shader.uniforms.uFieldCentre = { value: new THREE.Vector2() };
    material.userData.shader = shader;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float tip;
attribute vec4 iPlace;
attribute vec4 iColour;
uniform float uTime;
uniform vec2 uFieldCentre;
varying float vTip;
varying vec3 vRoot;
varying vec2 vWorldXZ;
${NOISE_GLSL}`,
      )
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = position;
{
  float c = cos(iPlace.w);
  float s = sin(iPlace.w);
  transformed.xz = vec2(c * position.x - s * position.z, s * position.x + c * position.z);
  // Shrinking into the ground towards the edge of the carpet
  float far = distance(iPlace.xz, uFieldCentre);
  float grow = 1.0 - smoothstep(${(FIELD_RADIUS - 16).toFixed(1)}, ${(FIELD_RADIUS - 2).toFixed(1)}, far);
  float height = iColour.a * grow;
  transformed.y *= height;
  transformed.xz *= mix(0.6, 1.0, grow);
  // The wind: a slow sway and gusts rolling across, tips moving most
  vec2 world = iPlace.xz + transformed.xz;
  float gust = islandNoise(world * 0.06 + vec2(uTime * 0.35, uTime * 0.2));
  float sway = sin(uTime * 1.6 + world.x * 0.35 + world.y * 0.25) * 0.5 + gust * 1.4 - 0.4;
  float bend = tip * tip * height;
  transformed.x += sway * bend * 0.45;
  transformed.z += sway * bend * 0.2;
  transformed += iPlace.xyz;
  vTip = tip;
  vRoot = iColour.rgb;
  vWorldXZ = iPlace.xz;
}`,
      )
      .replace(
        '#include <project_vertex>',
        `vec4 mvPosition = viewMatrix * vec4(transformed, 1.0);
gl_Position = projectionMatrix * mvPosition;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `vec4 worldPosition = vec4(transformed, 1.0);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vTip;
varying vec3 vRoot;
varying vec2 vWorldXZ;
${NOISE_GLSL}`,
      )
      .replace(
        '#include <normal_fragment_begin>',
        // Both faces lit as the ground is: a blade's back is not in shadow
        '#include <normal_fragment_begin>\nnormal = normalize(vNormal);',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  // The ground's colour as its shader paints it: the same broad patches
  vec3 root = vRoot;
  root *= 0.9 + 0.2 * islandFbm(vWorldXZ * 0.006);
  float patches = islandFbm(vWorldXZ * 0.045);
  root = mix(root, root * vec3(1.16, 1.08, 0.8), smoothstep(0.55, 0.8, patches) * 0.4);
  root *= 0.9 + 0.2 * smoothstep(0.25, 0.7, patches);
  // Lighter and warmer to the tips, as sunlit grass is
  vec3 tipColour = root * vec3(1.25, 1.3, 1.0) + vec3(0.05, 0.05, 0.01);
  diffuseColor.rgb = mix(root, tipColour, smoothstep(0.1, 1.0, vTip));
}`,
      );
  };
  return material;
}

/**
 * A fixed carpet of patches, laid once: the menu's small scene, where the
 * camera stays by the rider. `centre`: where it fades out from
 */
export function grassCarpet(
  patches: Patch[],
  centre: { x: number; z: number },
): THREE.InstancedMesh {
  const geometry = patchGeometry();
  const place = new Float32Array(patches.length * 4);
  const colour = new Float32Array(patches.length * 4);
  patches.forEach((p, i) => {
    place.set([p.x, p.y, p.z, p.turn], i * 4);
    colour.set([p.r, p.g, p.b, p.height], i * 4);
  });
  geometry.setAttribute('iPlace', new THREE.InstancedBufferAttribute(place, 4));
  geometry.setAttribute(
    'iColour',
    new THREE.InstancedBufferAttribute(colour, 4),
  );
  const material = grassMaterial();
  const set = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    set.call(material, shader, renderer);
    (shader.uniforms.uFieldCentre.value as THREE.Vector2).set(
      centre.x,
      centre.z,
    );
  };
  const mesh = new THREE.InstancedMesh(geometry, material, patches.length);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.name = 'grass-field';
  return mesh;
}

/**
 * The carpet around the camera: tiles of patches made as they come near
 * (a few a frame), kept while near, drawn in one instanced mesh
 */
export class GrassField {
  readonly object: THREE.InstancedMesh;
  private readonly tiles = new Map<string, Patch[]>();
  private readonly place: THREE.InstancedBufferAttribute;
  private readonly colour: THREE.InstancedBufferAttribute;
  private readonly material: THREE.MeshStandardMaterial;
  private last = new THREE.Vector2(Infinity, Infinity);
  private pending = false;

  constructor(
    private readonly ground: Ground,
    private readonly land: Land,
  ) {
    const geometry = patchGeometry();
    this.place = new THREE.InstancedBufferAttribute(
      new Float32Array(CAPACITY * 4),
      4,
    );
    this.colour = new THREE.InstancedBufferAttribute(
      new Float32Array(CAPACITY * 4),
      4,
    );
    this.place.setUsage(THREE.DynamicDrawUsage);
    this.colour.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('iPlace', this.place);
    geometry.setAttribute('iColour', this.colour);
    this.material = grassMaterial();
    this.object = new THREE.InstancedMesh(geometry, this.material, CAPACITY);
    this.object.count = 0;
    this.object.frustumCulled = false;
    this.object.receiveShadow = true;
    this.object.castShadow = false;
    this.object.name = 'grass-field';
  }

  /** Follows the camera; tiles missing are made, two a frame */
  update(x: number, z: number) {
    const shader = this.material.userData.shader as
      { uniforms: Record<string, THREE.IUniform> } | undefined;
    if (shader) (shader.uniforms.uFieldCentre.value as THREE.Vector2).set(x, z);
    if (!this.pending && this.last.distanceTo(new THREE.Vector2(x, z)) < 3)
      return;
    this.last.set(x, z);
    const t0x = Math.floor((x - FIELD_RADIUS) / TILE);
    const t1x = Math.floor((x + FIELD_RADIUS) / TILE);
    const t0z = Math.floor((z - FIELD_RADIUS) / TILE);
    const t1z = Math.floor((z + FIELD_RADIUS) / TILE);
    const wanted = new Set<string>();
    let made = 0;
    this.pending = false;
    let n = 0;
    const place = this.place.array as Float32Array;
    const colour = this.colour.array as Float32Array;
    const r2 = FIELD_RADIUS * FIELD_RADIUS;
    // Nearest tiles first, so the ground under the rider fills first
    const order: [number, number][] = [];
    for (let tz = t0z; tz <= t1z; tz += 1)
      for (let tx = t0x; tx <= t1x; tx += 1) order.push([tx, tz]);
    order.sort(
      (a, b) =>
        Math.hypot((a[0] + 0.5) * TILE - x, (a[1] + 0.5) * TILE - z) -
        Math.hypot((b[0] + 0.5) * TILE - x, (b[1] + 0.5) * TILE - z),
    );
    for (const [tx, tz] of order) {
      const key = `${tx},${tz}`;
      wanted.add(key);
      let patches = this.tiles.get(key);
      if (!patches) {
        if (made >= 2) {
          this.pending = true;
          continue;
        }
        patches = grassTile(this.ground, this.land, tx, tz);
        this.tiles.set(key, patches);
        made += 1;
      }
      for (const p of patches) {
        const dx = p.x - x;
        const dz = p.z - z;
        if (dx * dx + dz * dz > r2 || n >= CAPACITY) continue;
        place.set([p.x, p.y, p.z, p.turn], n * 4);
        colour.set([p.r, p.g, p.b, p.height], n * 4);
        n += 1;
      }
    }
    for (const key of this.tiles.keys())
      if (!wanted.has(key)) this.tiles.delete(key);
    this.object.count = n;
    this.place.clearUpdateRanges();
    this.place.addUpdateRange(0, n * 4);
    this.place.needsUpdate = true;
    this.colour.clearUpdateRanges();
    this.colour.addUpdateRange(0, n * 4);
    this.colour.needsUpdate = true;
  }

  drawn() {
    return this.object.count;
  }

  dispose() {
    this.object.geometry.dispose();
    this.material.dispose();
  }
}
