import * as THREE from 'three';

import { type Pace, unpaced } from '../../pace';
import { smoothstep } from '../../scene/random';
import { Ground, MORPH_GLSL } from '../ground';
import {
  type Cover,
  type Land,
  PARCEL_GLSL,
  PARCEL_GRID,
  PARCEL_TEXEL_OFFSET,
} from '../land';
import { withAtmosphere } from './atmosphere';
import {
  GROUND_TILE_SIZE,
  SURFACE_GLSL,
  withSurfaces,
} from './ground-textures';
import { NOISE_GLSL, islandUniforms, linear } from './shared';

/**
 * The ground of a Mediterranean island, painted rather than textured, from
 * the land's survey: bright meadows, dark leaf litter under the woods, the
 * ochre and sage of the garrigue on the dry slopes, lusher green along the
 * streams, golden alpine grass up high, warm limestone where it is steep,
 * pale sand on the beaches. Farmland is drawn by the shader parcel by
 * parcel (vines, olives, wheat, lavender, sunflowers, pasture) with hedges
 * and dry-stone walls on the borders.
 */
const GROUND = {
  seabed: linear(0xb9ab7a),
  sandWet: linear(0xd6c08c),
  sand: linear(0xf0dfae),
  meadowLight: linear(0x8cc544),
  meadow: linear(0x6aaa36),
  valley: linear(0x4f9030),
  forestFloor: linear(0x47702c),
  pineFloor: linear(0x6b7438),
  garrigue: linear(0xa8a660),
  garrigueSoil: linear(0xc4ad7c),
  alpine: linear(0xb6bf62),
  dry: linear(0xcdbb6c),
  bank: linear(0x4f8f36),
};

/** The colour of the ground at a vertex, from what covers it */
export function groundColour(
  out: THREE.Color,
  h: number,
  facingSouth: number,
  cover: Cover,
  hollow: number,
  jitter: number,
) {
  if (h < 0.6)
    return out.copy(GROUND.seabed).lerp(GROUND.sandWet, smoothstep(-5, 0.6, h));
  out.copy(GROUND.meadowLight).lerp(GROUND.meadow, 0.35 + jitter * 0.4);
  // Damp ground is lusher, crests drier
  out.lerp(
    GROUND.valley,
    Math.max(smoothstep(0, 6, hollow), cover.moisture) * 0.6,
  );
  // Garrigue: sage green over pale soil, patchy
  out.lerp(
    jitter > 0.55 ? GROUND.garrigueSoil : GROUND.garrigue,
    cover.scrub * 0.85,
  );
  // Leaf litter and needles under the woods
  out.lerp(
    cover.trees === 'fir' || cover.trees === 'pine'
      ? GROUND.pineFloor
      : GROUND.forestFloor,
    smoothstep(0.25, 0.75, cover.wood) * 0.8,
  );
  // Up high: alpine grass, gold where the sun hits all day
  out.lerp(GROUND.alpine, cover.alpine * 0.8);
  out.lerp(
    GROUND.dry,
    smoothstep(160, 520, h) * facingSouth * 0.4 +
      smoothstep(0, -6, hollow) * 0.2,
  );
  // Stream banks: deep green
  out.lerp(GROUND.bank, (1 - smoothstep(6, 26, cover.stream)) * 0.7);
  // No band of another green along the roads: the meadow runs to the
  // shoulder, where the road's own edge stops it
  // The beach
  out.lerp(GROUND.sand, cover.sand);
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
export function terrainMaterial(
  parcels: THREE.DataTexture,
): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
  });
  material.onBeforeCompile = (shader) => {
    withAtmosphere(shader);
    shader.uniforms.uTime = islandUniforms.uTime;
    shader.uniforms.uParcels = { value: parcels };
    withSurfaces(shader);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float farm;
attribute float coarse;
attribute vec3 coarseNormal;
attribute vec3 surface;
varying float vFarm;
varying vec3 vSurface;
varying vec3 vIslandWorld;
varying vec3 vIslandNormal;
${MORPH_GLSL}`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
// Far off, the fine ground eases into the coarse one it hands over to
float islandFar = islandMorph((modelMatrix * vec4(position, 1.0)).xz);
objectNormal = normalize(mix(objectNormal, coarseNormal, islandFar));`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
transformed.y = mix(transformed.y, coarse, islandFar);
vFarm = farm;
vSurface = surface;
vIslandWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
vIslandNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vFarm;
varying vec3 vSurface;
varying vec3 vIslandWorld;
varying vec3 vIslandNormal;
uniform sampler2D uParcels;
float islandRock = 0.0;
float islandFarmSoil = 0.0;
// The ground's relief under this pixel, world x and z: tilts the normal
vec2 islandRelief = vec2(0.0);
${NOISE_GLSL}
${PARCEL_GLSL}
${SURFACE_GLSL}

// A row pattern: 1 on the rows, 0 between, blurred to its mean when too fine to see
float islandRows(float across, float width) {
  float rows = 1.0 - smoothstep(width * 0.5, width * 0.5 + 0.12, abs(fract(across) - 0.5));
  float fade = clamp(1.6 - fwidth(across) * 2.2, 0.0, 1.0);
  return mix(width, rows, fade);
}
// Tree crowns on a grid, seen from above: 1 under a crown
float islandOrchard(vec2 local, float spacing, float radius) {
  vec2 id = floor(local / spacing);
  // Each tree a little off the grid and its own size, as planted trees grow
  float h = fract(sin(dot(id, vec2(127.1, 311.7))) * 43758.5453);
  vec2 cell = fract(local / spacing) - 0.5 - (vec2(h, fract(h * 7.31)) - 0.5) * 0.18;
  float r = radius * (0.8 + 0.35 * h);
  float d = length(cell) * spacing;
  float crowns = 1.0 - smoothstep(r - 0.5, r + 0.5, d);
  // Fades to the canopy's mean well before the grid can shimmer or read as
  // dots; the mean is mottled, as a hillside of trees is from afar
  float fade = clamp(1.4 - fwidth(local.x / spacing) * 14.0, 0.0, 1.0);
  float mean = 3.14 * radius * radius / (spacing * spacing);
  return mix(mean * (0.75 + 0.5 * islandNoise(local * 0.05)), crowns, fade);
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

  // Farmland: the survey's parcels, each its own crop, rows along the contours
  if (vFarm > 0.01) {
    vec3 parcel = islandParcel(p);
    ivec2 id = ivec2(parcel.xy);
    vec4 survey = texelFetch(uParcels, clamp(id + ${PARCEL_TEXEL_OFFSET}, 0, ${PARCEL_GRID - 1}), 0);
    int crop = int(survey.r * 255.0 + 0.5);
    if (crop > 0) {
      float angle = survey.g * 3.14159;
      int border = int(survey.b * 255.0 + 0.5);
      vec2 along = vec2(cos(angle), sin(angle));
      vec2 local = vec2(dot(p - islandParcelSeed(id), along), dot(p - islandParcelSeed(id), vec2(-along.y, along.x)));
      float wobble = islandNoise(p * 0.05);
      vec3 crop3;
      if (crop == 1) {
        // Vines: rows of leaves over bare, sun-baked soil
        vec3 soil = vec3(0.56, 0.43, 0.29);
        vec3 vine = vec3(0.25, 0.43, 0.13);
        crop3 = mix(soil, vine, islandRows(local.y / 2.6, 0.42));
      } else if (crop == 2) {
        // Olives: grey-green crowns on a grid over dry grass
        vec3 grass = vec3(0.47, 0.53, 0.27);
        vec3 crown = vec3(0.33, 0.39, 0.25);
        crop3 = mix(grass, crown, islandOrchard(local, 8.0, 2.4));
      } else if (crop == 3) {
        crop3 = mix(vec3(0.86, 0.72, 0.31), vec3(0.8, 0.64, 0.27), islandRows(local.y / 0.9, 0.5) * 0.6);
      } else if (crop == 4) {
        // Lavender: purple cushions in rows, pale earth between
        vec3 soil = vec3(0.6, 0.55, 0.42);
        vec3 bloom = vec3(0.49, 0.38, 0.76);
        crop3 = mix(soil, bloom, islandRows(local.y / 2.6, 0.55));
      } else if (crop == 5) {
        crop3 = mix(vec3(0.42, 0.66, 0.24), vec3(0.52, 0.72, 0.28), wobble);
      } else if (crop == 6) {
        // Orchards: rounder, greener crowns on mown grass
        crop3 = mix(vec3(0.5, 0.68, 0.3), vec3(0.22, 0.42, 0.14), islandOrchard(local, 7.0, 2.3));
      } else if (crop == 7) {
        // Stubble after the harvest, the combine's passes still showing
        crop3 = mix(vec3(0.82, 0.74, 0.5), vec3(0.74, 0.65, 0.42), islandRows(local.y / 6.0, 0.5) * 0.7);
      } else {
        // Sunflowers: yellow heads in green rows
        crop3 = mix(vec3(0.3, 0.45, 0.14), vec3(0.95, 0.76, 0.12), islandRows(local.y / 0.8, 0.7) * 0.85);
      }
      crop3 *= 0.93 + 0.12 * islandNoise(parcel.xy * 13.0 + p * 0.04);
      // Bare soil shows between vines, lavender, olives and in stubble
      islandFarmSoil = crop == 1 || crop == 4 ? 0.75 : crop == 7 ? 0.5 : crop == 2 ? 0.3 : crop == 3 ? 0.2 : 0.0;
      // The border: a hedge, a dry-stone wall, or a strip of grass
      vec3 edgeColour = border == 1 ? vec3(0.2, 0.36, 0.13) : border == 2 ? vec3(0.68, 0.64, 0.55) : vec3(0.55, 0.68, 0.3);
      float edgeWidth = border == 0 ? 0.9 : 1.4;
      float edge = 1.0 - smoothstep(edgeWidth - 0.3, edgeWidth + 0.3, parcel.z);
      crop3 = mix(crop3, edgeColour, edge);
      diffuseColor.rgb = mix(diffuseColor.rgb, crop3, vFarm);
    }
  }

  // Limestone on the steepest faces: the mountains stay green, cliffs show
  float edge = (islandNoise(p * 0.08) - 0.5) * 0.12;
  // Banks too steep for grass show their rock too: never a bare sheet of soil
  islandRock = smoothstep(0.74, 0.5, vIslandNormal.y + edge) * step(1.0, vIslandWorld.y);
  float strata = islandNoise(vec2(p.x * 0.03 + p.y * 0.02, vIslandWorld.y * 0.32));
  vec3 rock = mix(vec3(0.42, 0.38, 0.31), vec3(0.68, 0.61, 0.5), strata);
  // Beds of limestone a few metres thick, their joints in shadow, tilted
  // and wavering as real strata are
  float bed = fract(vIslandWorld.y / 3.6 + islandNoise(p * 0.015) * 1.4 + (p.x + p.y) * 0.004);
  rock *= 0.74 + 0.26 * smoothstep(0.0, 0.12, bed) * smoothstep(1.0, 0.85, bed);
  // Rain streaks down the face, ochre stains, grey where it stays damp
  float streak = islandNoise(vec2((p.x - p.y) * 0.35, vIslandWorld.y * 0.025));
  rock *= 0.82 + 0.3 * streak;
  float stain = smoothstep(0.55, 0.8, islandNoise(p * 0.02 + vIslandWorld.y * 0.01));
  rock = mix(rock, rock * vec3(1.12, 0.95, 0.72), stain * 0.6);
  // Scrub holds on the ledges, where the face eases
  float ledge = smoothstep(0.3, 0.5, vIslandNormal.y + (islandNoise(p * 0.05) - 0.5) * 0.3) * smoothstep(0.35, 0.6, islandNoise(p * 0.12));
  rock = mix(rock, vec3(0.2, 0.3, 0.13), ledge * 0.85);
  diffuseColor.rgb = mix(diffuseColor.rgb, rock, islandRock);

  // The surfaces: grass, soil, rock and sand, blended along their relief
  {
    vec4 weights = vec4(vSurface.x, max(vSurface.y, islandFarmSoil * vFarm), islandRock, vSurface.z);
    weights.x *= 1.0 - islandRock;
    weights.y *= 1.0 - islandRock;
    weights.w *= 1.0 - islandRock;
    vec3 tg = vec3(1.0), ts = vec3(1.0), tr = vec3(1.0), td = vec3(1.0);
    vec4 g = weights.x > 0.01 ? islandLayer(p / ${GROUND_TILE_SIZE[0].toFixed(2)}, 0.0, tg) : vec4(0.5, 0.5, 0.5, 0.0);
    vec4 s = weights.y > 0.01 ? islandLayer(p / ${GROUND_TILE_SIZE[1].toFixed(2)}, 1.0, ts) : vec4(0.5, 0.5, 0.5, 0.0);
    vec4 d = weights.w > 0.01 ? islandLayer(p / ${GROUND_TILE_SIZE[3].toFixed(2)}, 3.0, td) : vec4(0.5, 0.5, 0.5, 0.0);
    // Rock on cliffs: projected on the face it is, not stretched down it
    vec4 r = vec4(0.5, 0.5, 0.5, 0.0);
    if (weights.z > 0.01) {
      vec3 blend = pow(abs(vIslandNormal), vec3(4.0));
      blend /= blend.x + blend.y + blend.z;
      vec3 w = vIslandWorld / ${GROUND_TILE_SIZE[2].toFixed(2)};
      vec3 t1, t2, t3;
      r = islandLayer(w.xz, 2.0, t1) * blend.y + islandLayer(w.zy, 2.0, t2) * blend.x + islandLayer(w.xy, 2.0, t3) * blend.z;
      tr = t1 * blend.y + t2 * blend.x + t3 * blend.z;
    }
    // Height blending: where two meet, the higher relief wins
    vec4 h = vec4(g.a, s.a, r.a, d.a) + weights * 1.6;
    float top = max(max(h.x, h.y), max(h.z, h.w)) - 0.3;
    vec4 b = max(h - top, 0.0) * step(0.01, weights);
    b /= max(1e-4, b.x + b.y + b.z + b.w);
    vec4 surface = g * b.x + s * b.y + r * b.z + d * b.w;
    vec3 tint = tg * b.x + ts * b.y + tr * b.z + td * b.w;
    // The painted colour carries the surface's own detail, blade by blade
    diffuseColor.rgb *= mix(vec3(1.0), tint, 0.9);
    // Large soft patches, greener or drier: meadows are never one tone
    float patches = islandFbm(p * 0.045);
    vec3 dry = diffuseColor.rgb * vec3(1.16, 1.08, 0.8);
    diffuseColor.rgb = mix(diffuseColor.rgb, dry, smoothstep(0.55, 0.8, patches) * 0.4 * b.x);
    diffuseColor.rgb *= 0.9 + 0.2 * smoothstep(0.25, 0.7, patches);
    islandRelief = (surface.rg - 0.5) * 2.0;
  }
}`,
      )
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
normal = normalize(mix(normal, normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), islandRock));
// The surfaces' relief: clumps, pebbles, strata catch the light
normal = normalize(normal + (viewMatrix * vec4(islandRelief.x, 0.0, islandRelief.y, 0.0)).xyz * 0.9);`,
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
/** A stream's shore: grey-brown pebbles, a little green between */
const PEBBLES = new THREE.Color().setHex(0x9a917c, THREE.SRGBColorSpace);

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
  private readonly material: THREE.MeshStandardMaterial;
  private readonly parcels: THREE.DataTexture;
  private readonly far = new Map<string, THREE.Mesh>();
  private readonly near = new Map<string, THREE.Mesh>();
  private readonly colour = new THREE.Color();

  /** The terrain, its far blocks meshed in short turns */
  static async create(ground: Ground, land: Land, pace: Pace = unpaced) {
    const terrain = new TerrainLod(ground, land);
    await terrain.fill(pace);
    return terrain;
  }

  private constructor(
    private readonly ground: Ground,
    private readonly land: Land,
  ) {
    this.object.name = 'terrain';
    this.parcels = new THREE.DataTexture(
      land.parcelTexture(),
      PARCEL_GRID,
      PARCEL_GRID,
      THREE.RGBAFormat,
    );
    this.parcels.needsUpdate = true;
    this.material = terrainMaterial(this.parcels);
  }

  /** The whole island at the baked grid's step, block by block */
  private async fill(pace: Pace) {
    const { ground } = this;
    const { relief } = ground;
    const half = ((relief.size - 1) * relief.cell) / 2;
    for (let z = -half; z < half; z += BLOCK_SIZE)
      for (let x = -half; x < half; x += BLOCK_SIZE) {
        await pace();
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
  update(x: number, z: number, budget = 1) {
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
    // The height and normal the coarse ground has here: the fine chunks
    // morph into them with distance; the coarse blocks already are them
    const coarse = new Float32Array(count);
    const coarseNormals = new Float32Array(count * 3);
    // How much grass, bare soil and sand the ground shows here
    const surfaces = new Float32Array(count * 3);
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
      if (fine) {
        coarse[index] = g.macro(x, z) - drop;
        coarseNormals.set(g.coarseNormal(x, z), index * 3);
      } else {
        coarse[index] = h - drop;
        coarseNormals.set([nx / length, ny / length, nz / length], index * 3);
      }
      const slope = Math.hypot(hr - hl, hd - hu) / (2 * step);
      const facingSouth = Math.max(
        0,
        Math.min(1, ((hu - hd) / (2 * step)) * 3),
      );
      const jitter = Math.abs(
        (Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1,
      );
      const hollow = this.land.hollow(x, z);
      const road = fine ? g.roadDistance(x, z) : 99;
      const cover = this.land.cover(x, z, h, slope);
      groundColour(this.colour, h, facingSouth, cover, hollow, jitter);
      // Less sky, less light: the valleys and the feet of the slopes darken
      this.colour.multiplyScalar(0.62 + 0.38 * this.land.openness(x, z) ** 1.5);
      // The stream's shore: wet grey pebbles from the water's edge to the
      // grass, darker where the water laps them
      const stream = fine ? g.nearestStream(x, z) : null;
      const shore = stream
        ? 1 -
          smoothstep(
            Ground.shore - 0.4,
            Ground.shore + 1.4,
            stream.distance - stream.width / 2,
          )
        : 0;
      if (shore > 0) {
        const wet =
          1 - smoothstep(0, Ground.shore, stream!.distance - stream!.width / 2);
        this.colour.lerp(PEBBLES, shore * 0.9).multiplyScalar(1 - wet * 0.3);
      }
      colours.set([this.colour.r, this.colour.g, this.colour.b], index * 3);
      const sand = cover.sand;
      const soil = Math.min(
        1,
        Math.max(
          shore,
          cover.scrub * 0.75,
          smoothstep(0.35, 0.8, cover.wood) * 0.7,
          smoothstep(0.1, 0.6, cover.rock) * 0.8,
        ),
      );
      surfaces.set(
        [Math.max(0, 1 - Math.max(soil, sand) * 0.9), soil * (1 - sand), sand],
        index * 3,
      );
      // Where a crop may grow: not on a verge, a stream's banks or a village's streets
      farm[index] =
        smoothstep(4.5, 9, road) *
        smoothstep(4, 12, cover.stream) *
        smoothstep(0.55, 0.75, this.land.villageReach(x, z));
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
    geometry.setAttribute('coarse', new THREE.BufferAttribute(coarse, 1));
    geometry.setAttribute('surface', new THREE.BufferAttribute(surfaces, 3));
    geometry.setAttribute(
      'coarseNormal',
      new THREE.BufferAttribute(coarseNormals, 3),
    );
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
    this.parcels.dispose();
  }
}
