import * as THREE from 'three';

import { smoothstep } from '../../scene/random';
import type { Ground } from '../ground';
import type { Biome } from '../scatter';
import { NOISE_GLSL, islandUniforms, linear } from './shared';

/**
 * The ground's palette, painted: warm greens, golden sand, grey-violet rock.
 * Chosen to sit with the Quaternius foliage, whose greens it echoes.
 */
const GROUND = {
  sandWet: linear(0xc9b27e),
  sand: linear(0xead39a),
  meadowLight: linear(0x93c64c),
  meadow: linear(0x72a83c),
  forestFloor: linear(0x507f2e),
  dry: linear(0xc2b466),
  verge: linear(0xb3a273),
  rock: linear(0xa29c92),
  rockDark: linear(0x76716c),
  seabed: linear(0x9c9468),
};

/**
 * The colour of the ground at a vertex, from what is known there: height,
 * slope, which way it faces, the forest above it, the road beside it.
 */
function groundColour(
  out: THREE.Color,
  h: number,
  slope: number,
  facingSouth: number,
  forest: number,
  road: number,
  jitter: number,
) {
  if (h < 0.4)
    return out.copy(GROUND.seabed).lerp(GROUND.sandWet, smoothstep(-6, 0.4, h));
  out.copy(GROUND.meadowLight).lerp(GROUND.meadow, 0.5 + jitter * 0.5);
  // Darker under the trees, drier on high south-facing slopes
  out.lerp(GROUND.forestFloor, forest * 0.75);
  out.lerp(
    GROUND.dry,
    smoothstep(90, 260, h) * Math.max(0, facingSouth) * 0.55,
  );
  // Rock where it is steep or high
  const rock = Math.max(
    smoothstep(0.55, 0.95, slope),
    smoothstep(250, 330, h) * 0.8,
  );
  out.lerp(jitter > 0.5 ? GROUND.rock : GROUND.rockDark, rock);
  // Worn verges along the roads
  out.lerp(GROUND.verge, (1 - smoothstep(4.2, 6.5, road)) * 0.85);
  // The beach
  out.lerp(GROUND.sand, 1 - smoothstep(1.5, 4.5, h));
  return out;
}

/**
 * Terrain material: the standard PBR lighting and shadows of three.js, with
 * the vertex colours broken up per pixel by noise (no texture to fetch) and
 * rock painted on every steep face, however small.
 */
export function terrainMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = islandUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vIslandWorld;\nvarying vec3 vIslandNormal;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vIslandWorld = (modelMatrix * vec4(position, 1.0)).xyz;
vIslandNormal = normalize(mat3(modelMatrix) * normal);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vIslandWorld;
varying vec3 vIslandNormal;
float islandRock = 0.0;
${NOISE_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec2 p = vIslandWorld.xz;
  // Large patches, then grain: the eye reads a painted field, not a gradient
  // Broad, quiet variation: fields, not noise
  float macro = islandFbm(p * 0.006);
  float patches = islandFbm(p * 0.02 + 13.0);
  diffuseColor.rgb *= 0.88 + 0.22 * macro;
  vec3 warm = diffuseColor.rgb * vec3(1.08, 1.03, 0.82);
  diffuseColor.rgb = mix(diffuseColor.rgb, warm, smoothstep(0.45, 0.7, patches) * 0.6);
  // Rock on the steepest faces only: the mountains stay green, cliffs show
  // Ragged edge: noise decides where grass gives way, not the grid
  float edge = (islandNoise(p * 0.08) - 0.5) * 0.12;
  islandRock = smoothstep(0.6, 0.48, vIslandNormal.y + edge) * step(1.0, vIslandWorld.y);
  float strata = islandNoise(vec2(p.x * 0.03, vIslandWorld.y * 0.35));
  vec3 rock = mix(vec3(0.46, 0.43, 0.39), vec3(0.64, 0.6, 0.54), strata);
  diffuseColor.rgb = mix(diffuseColor.rgb, rock, islandRock);
}`,
      )
      // Rock faces faceted, the low-poly way; grass stays smooth
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
normal = normalize(mix(normal, normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), islandRock));`,
      );
  };
  return material;
}

/** m per side of a terrain chunk */
const CHUNK_SIZE = 400;
/** Chunks this close to the focus get the fine mesh, m */
const NEAR_RADIUS = 750;
/** m between vertices: fine near the camera, the baked grid's beyond */
const NEAR_STEP = 4;
const FAR_STEP = 20;
/** Skirts hang this far down each chunk's edge: no crack between levels */
const SKIRT = 8;

/**
 * The terrain in chunks, at two levels of detail: everywhere the baked
 * grid (20 m), and around the camera a 4 m mesh with the roads' beds cut
 * into it. Fine chunks are built a couple per frame as the camera moves.
 */
export class TerrainLod {
  readonly object = new THREE.Group();
  private readonly material = terrainMaterial();
  private readonly far = new Map<string, THREE.Mesh>();
  private readonly near = new Map<string, THREE.Mesh>();
  private readonly colour = new THREE.Color();

  constructor(
    private readonly ground: Ground,
    private readonly biome: Biome,
  ) {
    this.object.name = 'terrain';
    const { relief } = ground;
    const half = ((relief.size - 1) * relief.cell) / 2;
    for (let z = -half; z < half; z += CHUNK_SIZE)
      for (let x = -half; x < half; x += CHUNK_SIZE) {
        const mesh = this.chunk(x, z, FAR_STEP, (px, pz) =>
          ground.macro(px, pz),
        );
        if (!mesh) continue;
        this.far.set(`${x},${z}`, mesh);
        this.object.add(mesh);
      }
  }

  /** Fine chunks in, far ones out, around the focus; a budget per frame */
  update(x: number, z: number, budget = 2) {
    const wanted = new Set<string>();
    const queue: { key: string; x: number; z: number; d: number }[] = [];
    for (const key of this.far.keys()) {
      const [cx, cz] = key.split(',').map(Number);
      const d = Math.hypot(cx + CHUNK_SIZE / 2 - x, cz + CHUNK_SIZE / 2 - z);
      if (d > NEAR_RADIUS + CHUNK_SIZE * 0.7) continue;
      wanted.add(key);
      if (!this.near.has(key)) queue.push({ key, x: cx, z: cz, d });
    }
    queue.sort((a, b) => a.d - b.d);
    for (const item of queue.slice(0, budget)) {
      const mesh = this.chunk(item.x, item.z, NEAR_STEP, (px, pz) =>
        this.ground.height(px, pz),
      );
      if (!mesh) continue;
      this.near.set(item.key, mesh);
      this.object.add(mesh);
    }
    for (const [key, mesh] of this.near)
      if (!wanted.has(key)) {
        this.object.remove(mesh);
        mesh.geometry.dispose();
        this.near.delete(key);
      }
    for (const [key, mesh] of this.far) mesh.visible = !this.near.has(key);
  }

  /** A chunk's mesh, or null for open sea */
  private chunk(
    x0: number,
    z0: number,
    step: number,
    height: (x: number, z: number) => number,
  ): THREE.Mesh | null {
    const n = Math.round(CHUNK_SIZE / step) + 1;
    // Heights with a one-vertex border, for normals that match across chunks
    const m = n + 2;
    const heights = new Float32Array(m * m);
    let top = -Infinity;
    for (let j = 0; j < m; j += 1)
      for (let i = 0; i < m; i += 1) {
        const h = height(x0 + (i - 1) * step, z0 + (j - 1) * step);
        heights[j * m + i] = h;
        top = Math.max(top, h);
      }
    if (top < -6) return null;
    // Grid, then a skirt ring
    const count = n * n + 4 * (n - 1);
    const positions = new Float32Array(count * 3);
    const normals = new Float32Array(count * 3);
    const colours = new Float32Array(count * 3);
    const at = (i: number, j: number) => heights[(j + 1) * m + i + 1];
    const put = (index: number, i: number, j: number, drop: number) => {
      const x = x0 + i * step;
      const z = z0 + j * step;
      const h = at(i, j);
      const hl = at(i - 1, j);
      const hr = at(i + 1, j);
      const hu = at(i, j - 1);
      const hd = at(i, j + 1);
      const nx = hl - hr;
      const nz = hu - hd;
      const ny = 2 * step;
      const length = Math.hypot(nx, ny, nz);
      positions.set([x, h - drop, z], index * 3);
      normals.set([nx / length, ny / length, nz / length], index * 3);
      const slope = Math.hypot(hr - hl, hd - hu) / (2 * step);
      const facingSouth = Math.max(
        0,
        Math.min(1, ((hu - hd) / (2 * step)) * 3),
      );
      const jitter = Math.abs(
        (Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1,
      );
      groundColour(
        this.colour,
        h,
        slope,
        facingSouth,
        this.biome.forest(x, z),
        step === NEAR_STEP ? this.ground.roadDistance(x, z) : 99,
        jitter,
      );
      colours.set([this.colour.r, this.colour.g, this.colour.b], index * 3);
    };
    for (let j = 0; j < n; j += 1)
      for (let i = 0; i < n; i += 1) put(j * n + i, i, j, 0);
    // The skirt: the border vertices again, lowered
    const border: [number, number][] = [];
    for (let i = 0; i < n - 1; i += 1) border.push([i, 0]);
    for (let j = 0; j < n - 1; j += 1) border.push([n - 1, j]);
    for (let i = n - 1; i > 0; i -= 1) border.push([i, n - 1]);
    for (let j = n - 1; j > 0; j -= 1) border.push([0, j]);
    border.forEach(([i, j], k) => put(n * n + k, i, j, SKIRT));
    const indices: number[] = [];
    for (let j = 0; j < n - 1; j += 1)
      for (let i = 0; i < n - 1; i += 1) {
        const a = j * n + i;
        indices.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
      }
    border.forEach(([i, j], k) => {
      const [ni, nj] = border[(k + 1) % border.length];
      const top0 = j * n + i;
      const top1 = nj * n + ni;
      const low0 = n * n + k;
      const low1 = n * n + ((k + 1) % border.length);
      indices.push(top0, low0, top1, top1, low0, low1);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    geometry.setIndex(indices);
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.receiveShadow = true;
    mesh.castShadow = step === NEAR_STEP;
    return mesh;
  }

  dispose() {
    for (const mesh of [...this.far.values(), ...this.near.values()])
      mesh.geometry.dispose();
    this.material.dispose();
  }
}
