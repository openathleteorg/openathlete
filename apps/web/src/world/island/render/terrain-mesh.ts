import * as THREE from 'three';

import { smoothstep } from '../../scene/random';
import type { Ground } from '../ground';
import type { Biome } from '../scatter';
import { NOISE_GLSL, islandUniforms, linear } from './shared';

/**
 * The ground of a Mediterranean island, painted rather than textured:
 * bright lowland meadows, lusher valley floors, golden dry slopes up high,
 * warm limestone where it is steep, pale sand on the beaches. Farmland is a
 * patchwork drawn by the shader (wheat, vines, lavender, pasture) with
 * hedges between the plots.
 */
const GROUND = {
  seabed: linear(0xb9ab7a),
  sandWet: linear(0xd6c08c),
  sand: linear(0xf0dfae),
  meadowLight: linear(0x9fcd52),
  meadow: linear(0x7cb444),
  valley: linear(0x5f9a38),
  forestFloor: linear(0x4f8231),
  alpine: linear(0xb6bf62),
  dry: linear(0xcdbb6c),
  verge: linear(0xc7b487),
};

/** The colour of the ground at a vertex: height, aspect, forest, road, hollows */
function groundColour(
  out: THREE.Color,
  h: number,
  facingSouth: number,
  forest: number,
  road: number,
  hollow: number,
  jitter: number,
) {
  if (h < 0.6)
    return out.copy(GROUND.seabed).lerp(GROUND.sandWet, smoothstep(-5, 0.6, h));
  out.copy(GROUND.meadowLight).lerp(GROUND.meadow, 0.35 + jitter * 0.4);
  // Valley floors and hollows are lusher; crests drier
  out.lerp(GROUND.valley, smoothstep(0, 6, hollow) * 0.7);
  out.lerp(GROUND.forestFloor, forest * 0.7);
  // Up high: alpine grass, gold where the sun hits all day
  out.lerp(GROUND.alpine, smoothstep(380, 620, h) * 0.75);
  out.lerp(
    GROUND.dry,
    smoothstep(160, 520, h) * facingSouth * 0.5 +
      smoothstep(0, -6, hollow) * 0.25,
  );
  // Worn verges along the roads
  out.lerp(GROUND.verge, (1 - smoothstep(4.4, 6.8, road)) * 0.8);
  // The beach
  out.lerp(GROUND.sand, 1 - smoothstep(1.8, 5, h));
  // Light and shade the sun cannot give: hollows darker, crests lighter
  return out.multiplyScalar(
    1 - Math.max(-0.12, Math.min(0.22, hollow * 0.035)),
  );
}

/**
 * The terrain's material: three.js' lighting and shadows, the vertex colours
 * broken up per pixel, rock on every steep face (faceted, the low-poly way),
 * and the farmland patchwork where the `farm` attribute says so.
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
        '#include <common>\nattribute float farm;\nvarying float vFarm;\nvarying vec3 vIslandWorld;\nvarying vec3 vIslandNormal;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vFarm = farm;
vIslandWorld = (modelMatrix * vec4(position, 1.0)).xyz;
vIslandNormal = normalize(mat3(modelMatrix) * normal);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vFarm;
varying vec3 vIslandWorld;
varying vec3 vIslandNormal;
float islandRock = 0.0;
${NOISE_GLSL}
vec2 islandHash2(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}
// Voronoi: the plot a point is in, and how far it is from the plot's edge
vec3 islandPlots(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  vec2 id = vec2(0.0);
  for (int j = -1; j <= 1; j++)
    for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(float(i), float(j));
      vec2 r = o + islandHash2(cell + o) * 0.8 + 0.1 - f;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; id = cell + o; }
      else if (d < d2) { d2 = d; }
    }
  return vec3(id, sqrt(d2) - sqrt(d1));
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec2 p = vIslandWorld.xz;
  // Broad, quiet variation: fields of colour, not noise
  float macro = islandFbm(p * 0.006);
  diffuseColor.rgb *= 0.9 + 0.2 * macro;
  diffuseColor.rgb *= 0.97 + 0.06 * islandNoise(p * 0.9);

  // Farmland: plots about 90 m across, each its own crop
  if (vFarm > 0.01) {
    // Warped, so plots follow no grid: some long, some small
    vec2 warped = p + vec2(islandFbm(p * 0.004), islandFbm(p * 0.004 + 17.0)) * 160.0;
    vec3 plot = islandPlots(warped / vec2(110.0, 70.0));
    float pick = islandHash2(plot.xy).x;
    float angle = islandHash2(plot.xy + 7.0).y * 3.1416;
    vec2 along = vec2(cos(angle), sin(angle));
    float across = dot(p, vec2(-along.y, along.x)) / 2.6;
    float rows = abs(fract(across) - 0.5) * 2.0;
    // Rows blur into their average colour when they get too small to see
    float fade = clamp(1.5 - fwidth(across) * 2.0, 0.0, 1.0);
    vec3 crop;
    if (pick < 0.22) crop = vec3(0.86, 0.72, 0.30);
    else if (pick < 0.40) {
      vec3 soil = vec3(0.55, 0.42, 0.28);
      vec3 vine = vec3(0.24, 0.42, 0.12);
      crop = mix(vine, soil, mix(0.45, smoothstep(0.35, 0.6, rows), fade));
    } else if (pick < 0.50) {
      vec3 soil = vec3(0.45, 0.47, 0.30);
      vec3 flower = vec3(0.47, 0.36, 0.74);
      crop = mix(flower, soil, mix(0.4, smoothstep(0.4, 0.7, rows), fade));
    } else if (pick < 0.66) crop = vec3(0.58, 0.74, 0.27);
    else if (pick < 0.80) crop = vec3(0.72, 0.64, 0.38);
    else crop = diffuseColor.rgb * 1.05;
    crop *= 0.92 + 0.12 * islandNoise(plot.xy * 13.0 + p * 0.04);
    // Hedges and tracks between the plots
    float hedge = 1.0 - smoothstep(0.012, 0.03, plot.z);
    crop = mix(crop, vec3(0.20, 0.36, 0.13), hedge);
    diffuseColor.rgb = mix(diffuseColor.rgb, crop, vFarm);
  }

  // Limestone on the steepest faces: the mountains stay green, cliffs show
  float edge = (islandNoise(p * 0.08) - 0.5) * 0.12;
  islandRock = smoothstep(0.6, 0.47, vIslandNormal.y + edge) * step(1.0, vIslandWorld.y);
  float strata = islandNoise(vec2(p.x * 0.03 + p.y * 0.02, vIslandWorld.y * 0.32));
  vec3 rock = mix(vec3(0.56, 0.5, 0.42), vec3(0.78, 0.72, 0.62), strata);
  diffuseColor.rgb = mix(diffuseColor.rgb, rock, islandRock);
}`,
      )
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
normal = normalize(mix(normal, normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), islandRock));`,
      );
  };
  return material;
}

/** m per side of a fine terrain chunk */
const CHUNK_SIZE = 400;
/** m per side of a far chunk: four fine chunks, so a quarter of the draws */
const BLOCK_SIZE = 800;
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
    for (let z = -half; z < half; z += BLOCK_SIZE)
      for (let x = -half; x < half; x += BLOCK_SIZE) {
        const mesh = this.chunk(x, z, BLOCK_SIZE, FAR_STEP, (px, pz) =>
          ground.macro(px, pz),
        );
        if (!mesh) continue;
        this.far.set(`${x},${z}`, mesh);
        this.object.add(mesh);
      }
  }

  /**
   * Fine chunks in around the focus, a block of four at a time (a far block
   * is either all coarse or all fine), a few per frame.
   */
  update(x: number, z: number, budget = 2) {
    const wanted = new Set<string>();
    const queue: { key: string; x: number; z: number; d: number }[] = [];
    const blocks = new Set<string>();
    for (const key of this.far.keys()) {
      const [bx, bz] = key.split(',').map(Number);
      const d = Math.hypot(bx + BLOCK_SIZE / 2 - x, bz + BLOCK_SIZE / 2 - z);
      if (d > NEAR_RADIUS + BLOCK_SIZE * 0.6) continue;
      blocks.add(key);
      for (let cz = bz; cz < bz + BLOCK_SIZE; cz += CHUNK_SIZE)
        for (let cx = bx; cx < bx + BLOCK_SIZE; cx += CHUNK_SIZE) {
          const sub = `${cx},${cz}`;
          wanted.add(sub);
          if (!this.near.has(sub))
            queue.push({
              key: sub,
              x: cx,
              z: cz,
              d: Math.hypot(cx + CHUNK_SIZE / 2 - x, cz + CHUNK_SIZE / 2 - z),
            });
        }
    }
    queue.sort((a, b) => a.d - b.d);
    for (const item of queue.slice(0, budget)) {
      const mesh = this.chunk(item.x, item.z, CHUNK_SIZE, NEAR_STEP, (px, pz) =>
        this.ground.height(px, pz),
      );
      // Open sea: remember it as done, with nothing to draw
      this.near.set(item.key, mesh ?? new THREE.Mesh());
      if (mesh) this.object.add(mesh);
    }
    for (const [key, mesh] of this.near)
      if (!wanted.has(key)) {
        this.object.remove(mesh);
        mesh.geometry.dispose();
        this.near.delete(key);
      }
    // A far block hides once all four of its fine chunks are in
    for (const [key, mesh] of this.far) {
      const [bx, bz] = key.split(',').map(Number);
      let complete = blocks.has(key);
      for (let cz = bz; complete && cz < bz + BLOCK_SIZE; cz += CHUNK_SIZE)
        for (let cx = bx; complete && cx < bx + BLOCK_SIZE; cx += CHUNK_SIZE)
          complete = this.near.has(`${cx},${cz}`);
      mesh.visible = !complete;
    }
  }

  /** A chunk's mesh, or null for open sea */
  private chunk(
    x0: number,
    z0: number,
    size: number,
    step: number,
    height: (x: number, z: number) => number,
  ): THREE.Mesh | null {
    const n = Math.round(size / step) + 1;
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
    const count = n * n + 4 * (n - 1);
    const positions = new Float32Array(count * 3);
    const normals = new Float32Array(count * 3);
    const colours = new Float32Array(count * 3);
    const farm = new Float32Array(count);
    const at = (i: number, j: number) => heights[(j + 1) * m + i + 1];
    const fine = step === NEAR_STEP;
    const g = this.ground;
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
      // How far the ground sits below its surroundings, 40 m round: hollows
      const around =
        (g.macro(x + 40, z) +
          g.macro(x - 40, z) +
          g.macro(x, z + 40) +
          g.macro(x, z - 40)) /
        4;
      const hollow = around - g.macro(x, z);
      const road = fine ? g.roadDistance(x, z) : 99;
      groundColour(
        this.colour,
        h,
        facingSouth,
        this.biome.forest(x, z),
        road,
        hollow,
        jitter,
      );
      colours.set([this.colour.r, this.colour.g, this.colour.b], index * 3);
      farm[index] =
        this.biome.farmland(x, z, h, slope) * smoothstep(4.5, 9, road);
    };
    for (let j = 0; j < n; j += 1)
      for (let i = 0; i < n; i += 1) put(j * n + i, i, j, 0);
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
    geometry.setAttribute('farm', new THREE.BufferAttribute(farm, 1));
    geometry.setIndex(indices);
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.receiveShadow = true;
    mesh.castShadow = fine;
    return mesh;
  }

  dispose() {
    for (const mesh of [...this.far.values(), ...this.near.values()])
      mesh.geometry.dispose();
    this.material.dispose();
  }
}
