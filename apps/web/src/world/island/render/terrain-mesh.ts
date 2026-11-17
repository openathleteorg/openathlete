import * as THREE from 'three';

import { smoothstep } from '../../scene/random';
import type { Heightfield } from '../heightfield';
import type { Biome } from '../scatter';
import { NOISE_GLSL, islandUniforms, linear } from './shared';

/** Cells per side of a chunk: chunks are culled one by one */
const CHUNK = 80;

/**
 * The ground's palette, painted: warm greens, golden sand, grey-violet rock.
 * Chosen to sit with the Quaternius foliage, whose greens it echoes.
 */
const GROUND = {
  sandWet: linear(0xc9b27e),
  sand: linear(0xead39a),
  meadowLight: linear(0x7aa444),
  meadow: linear(0x5b8c34),
  forestFloor: linear(0x416b28),
  dry: linear(0xa9a356),
  verge: linear(0xa69769),
  rock: linear(0x8f8a82),
  rockDark: linear(0x6a6670),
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
${NOISE_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec2 p = vIslandWorld.xz;
  // Large patches, then grain: the eye reads a painted field, not a gradient
  float macro = islandFbm(p * 0.012);
  float patches = islandFbm(p * 0.045 + 13.0);
  float grain = islandNoise(p * 0.55) * 0.6 + islandNoise(p * 2.1) * 0.4;
  diffuseColor.rgb *= 0.66 + 0.55 * macro + 0.14 * (grain - 0.5);
  // Patches of warmer and cooler green, as a painter would lay them
  vec3 warm = diffuseColor.rgb * vec3(1.18, 1.05, 0.7);
  vec3 cool = diffuseColor.rgb * vec3(0.8, 0.95, 1.0);
  diffuseColor.rgb = mix(cool, warm, smoothstep(0.35, 0.65, patches));
  // Rock on every steep face, striated
  float steep = smoothstep(0.78, 0.6, vIslandNormal.y);
  float strata = islandNoise(vec2(p.x * 0.05, vIslandWorld.y * 0.6));
  vec3 rock = mix(vec3(0.33, 0.31, 0.30), vec3(0.47, 0.45, 0.42), strata);
  diffuseColor.rgb = mix(diffuseColor.rgb, rock * (0.85 + 0.3 * grain), steep * step(1.0, vIslandWorld.y));
}`,
      );
  };
  return material;
}

/** The terrain as chunks of CHUNK cells, the open sea left out */
export function terrainMeshes(
  field: Heightfield,
  biome: Biome,
): THREE.Object3D {
  const group = new THREE.Group();
  group.name = 'terrain';
  const material = terrainMaterial();
  const { size, cell, origin, heights, roadDistance } = field;
  const colour = new THREE.Color();

  for (let cj = 0; cj < size - 1; cj += CHUNK)
    for (let ci = 0; ci < size - 1; ci += CHUNK) {
      const w = Math.min(CHUNK, size - 1 - ci) + 1;
      const d = Math.min(CHUNK, size - 1 - cj) + 1;
      let top = -Infinity;
      for (let j = 0; j < d; j += 1)
        for (let i = 0; i < w; i += 1)
          top = Math.max(top, heights[(cj + j) * size + ci + i]);
      // Deep sea: the water covers it, nothing to draw
      if (top < -6) continue;

      const positions = new Float32Array(w * d * 3);
      const normals = new Float32Array(w * d * 3);
      const colours = new Float32Array(w * d * 3);
      for (let j = 0; j < d; j += 1)
        for (let i = 0; i < w; i += 1) {
          const gi = ci + i;
          const gj = cj + j;
          const index = gj * size + gi;
          const h = heights[index];
          const x = origin + gi * cell;
          const z = origin + gj * cell;
          const k = (j * w + i) * 3;
          positions[k] = x;
          positions[k + 1] = h;
          positions[k + 2] = z;
          const hl = heights[gj * size + Math.max(0, gi - 1)];
          const hr = heights[gj * size + Math.min(size - 1, gi + 1)];
          const hu = heights[Math.max(0, gj - 1) * size + gi];
          const hd = heights[Math.min(size - 1, gj + 1) * size + gi];
          const nx = hl - hr;
          const nz = hu - hd;
          const ny = 2 * cell;
          const length = Math.hypot(nx, ny, nz);
          normals[k] = nx / length;
          normals[k + 1] = ny / length;
          normals[k + 2] = nz / length;
          const slope = Math.hypot(hr - hl, hd - hu) / (2 * cell);
          // Facing south (+z) gets the most sun on this island
          const facingSouth =
            hd - hu < 0 ? Math.min(1, ((hu - hd) / (2 * cell)) * 3) : 0;
          const jitter = (Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
          groundColour(
            colour,
            h,
            slope,
            facingSouth,
            biome.forest(x, z),
            roadDistance[index],
            Math.abs(jitter),
          );
          colours[k] = colour.r;
          colours[k + 1] = colour.g;
          colours[k + 2] = colour.b;
        }
      const indices = new Uint16Array((w - 1) * (d - 1) * 6);
      let n = 0;
      for (let j = 0; j < d - 1; j += 1)
        for (let i = 0; i < w - 1; i += 1) {
          const a = j * w + i;
          const b = a + 1;
          const c = a + w;
          const e = c + 1;
          indices[n++] = a;
          indices[n++] = c;
          indices[n++] = b;
          indices[n++] = b;
          indices[n++] = c;
          indices[n++] = e;
        }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(positions, 3),
      );
      geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
      geometry.setIndex(new THREE.BufferAttribute(indices, 1));
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      group.add(mesh);
    }
  return group;
}
