import * as THREE from 'three';

import { rng } from '../../scene/random';

/**
 * The ground's surfaces, generated when the island loads: grass, bare soil,
 * rock and sand, each a tileable square that carries what vertex colours
 * cannot: the clumps of the grass, the pebbles in the soil, the strata and
 * cracks of the rock, the ripples of the sand.
 *
 * Each texel packs the surface's relief and tone, not its colour (the
 * painted ground keeps its colours): RG the normal's x and z, B the tone
 * (0.5 leaves the colour as painted), A the height, used to blend one
 * surface into another along its relief (grass stays on its clumps as the
 * soil shows between them).
 */

export const GROUND_LAYERS = { grass: 0, soil: 1, rock: 2, sand: 3 } as const;
/** m per tile of each layer, in the same order */
export const GROUND_TILE_SIZE = [2, 3.4, 7, 4.5];

const SIZE = 256;

/** Value noise that wraps every `period` cells: tileable by construction */
function periodic(seed: number) {
  const hash = (i: number, j: number, period: number) => {
    const a = ((i % period) + period) % period;
    const b = ((j % period) + period) % period;
    let h =
      Math.imul(a + seed * 131, 0x27d4eb2d) ^ Math.imul(b + 7, 0x165667b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
  };
  return (x: number, y: number, period: number) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const u = x - i;
    const v = y - j;
    const su = u * u * (3 - 2 * u);
    const sv = v * v * (3 - 2 * v);
    const a = hash(i, j, period);
    const b = hash(i + 1, j, period);
    const c = hash(i, j + 1, period);
    const d = hash(i + 1, j + 1, period);
    return a + (b - a) * su + (c - a) * sv + (a - b - c + d) * su * sv;
  };
}

/** Octaves of the periodic noise over the unit square, 0 to 1 */
function fbm(
  noise: ReturnType<typeof periodic>,
  u: number,
  v: number,
  base: number,
  octaves: number,
) {
  let sum = 0;
  let amplitude = 0.5;
  let total = 0;
  let period = base;
  for (let o = 0; o < octaves; o += 1) {
    sum += noise(u * period, v * period, period) * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    period *= 2;
  }
  return sum / total;
}

/** Cellular noise wrapping on the unit square: distance to the nearest two points */
function cells(count: number, seed: number) {
  const random = rng(seed);
  const points = Array.from({ length: count * count }, (_, k) => [
    ((k % count) + random()) / count,
    (Math.floor(k / count) + random()) / count,
  ]);
  return (u: number, v: number) => {
    const ci = Math.floor(u * count);
    const cj = Math.floor(v * count);
    let d1 = 9;
    let d2 = 9;
    for (let dj = -1; dj <= 1; dj += 1)
      for (let di = -1; di <= 1; di += 1) {
        const i = ci + di;
        const j = cj + dj;
        const wi = ((i % count) + count) % count;
        const wj = ((j % count) + count) % count;
        const [px, py] = points[wj * count + wi];
        const x = px + (i - wi) / count;
        const y = py + (j - wj) / count;
        const d = Math.hypot(x - u, y - v);
        if (d < d1) {
          d2 = d1;
          d1 = d;
        } else if (d < d2) d2 = d;
      }
    return { d1: d1 * count, d2: d2 * count };
  };
}

/** Adds round bumps (pebbles, clumps) to a height field, wrapping */
function splat(
  height: Float32Array,
  tone: Float32Array,
  count: number,
  radius: [number, number],
  lift: number,
  toneShift: [number, number],
  seed: number,
  stretch = 1,
) {
  const random = rng(seed);
  for (let n = 0; n < count; n += 1) {
    const cx = random() * SIZE;
    const cy = random() * SIZE;
    const r = radius[0] + random() * (radius[1] - radius[0]);
    const shade = toneShift[0] + random() * (toneShift[1] - toneShift[0]);
    const reach = Math.ceil(r * stretch * 1.6);
    for (let dy = -reach; dy <= reach; dy += 1)
      for (let dx = -reach; dx <= reach; dx += 1) {
        const d = Math.hypot(dx, dy / stretch) / r;
        if (d >= 1) continue;
        const k = 1 - d * d;
        const x = (((Math.round(cx) + dx) % SIZE) + SIZE) % SIZE;
        const y = (((Math.round(cy) + dy) % SIZE) + SIZE) % SIZE;
        const i = y * SIZE + x;
        const h = Math.sqrt(k) * lift;
        if (h > height[i]) {
          height[i] = h;
          tone[i] = 0.5 + shade * k;
        }
      }
  }
}

function grass(height: Float32Array, tone: Float32Array) {
  const noise = periodic(11);
  for (let y = 0; y < SIZE; y += 1)
    for (let x = 0; x < SIZE; x += 1) {
      const i = y * SIZE + x;
      const n = fbm(noise, x / SIZE, y / SIZE, 6, 4);
      // The ground between the tufts: dark, a little bare
      height[i] = n * 0.25;
      tone[i] = 0.3 + n * 0.12;
    }
  // Tufts, many and small, lighter where the sun catches their tips
  splat(height, tone, 4200, [1.6, 3.6], 0.95, [0.1, 0.24], 12, 1.8);
  // A few broad clumps and flowering patches
  splat(height, tone, 700, [4, 7], 0.8, [0.02, 0.14], 13);
}

function soil(height: Float32Array, tone: Float32Array) {
  const noise = periodic(21);
  const crack = cells(9, 22);
  for (let y = 0; y < SIZE; y += 1)
    for (let x = 0; x < SIZE; x += 1) {
      const i = y * SIZE + x;
      const u = x / SIZE;
      const v = y / SIZE;
      const n = fbm(noise, u, v, 5, 5);
      const { d1, d2 } = crack(u, v);
      // Dried cracks between clods
      const edge = Math.min(1, (d2 - d1) * 6);
      height[i] = n * 0.45 * (0.5 + 0.5 * edge);
      tone[i] = 0.44 + n * 0.16 - (1 - edge) * 0.12;
    }
  // Pebbles, pale, and small stones
  splat(height, tone, 700, [1.2, 3], 0.7, [0.08, 0.2], 23);
  splat(height, tone, 70, [3.5, 6], 0.9, [0.05, 0.16], 24);
}

function rock(height: Float32Array, tone: Float32Array) {
  const noise = periodic(31);
  const blocks = cells(6, 32);
  for (let y = 0; y < SIZE; y += 1)
    for (let x = 0; x < SIZE; x += 1) {
      const i = y * SIZE + x;
      const u = x / SIZE;
      const v = y / SIZE;
      const warp = fbm(noise, u, v, 3, 3);
      // Strata: bands across, warped, each its own shade
      const band = v * 7 + warp * 1.6;
      const stratum = band - Math.floor(band);
      const layer = noise(Math.floor(band), 0.5, 7);
      const { d1, d2 } = blocks(u, v);
      const joint = Math.min(1, (d2 - d1) * 5);
      const n = fbm(noise, u + 0.37, v, 8, 4);
      height[i] =
        (0.5 + 0.3 * Math.min(1, stratum * 6)) * (0.35 + 0.65 * joint) +
        n * 0.2;
      tone[i] =
        0.38 +
        layer * 0.22 +
        n * 0.12 -
        (1 - joint) * 0.18 -
        (stratum < 0.06 ? 0.08 : 0);
    }
}

function sand(height: Float32Array, tone: Float32Array) {
  const noise = periodic(41);
  for (let y = 0; y < SIZE; y += 1)
    for (let x = 0; x < SIZE; x += 1) {
      const i = y * SIZE + x;
      const u = x / SIZE;
      const v = y / SIZE;
      const warp = fbm(noise, u, v, 3, 3);
      // Wind ripples, a few centimetres apart, wandering
      const ripple = Math.sin((u * 18 + warp * 3) * Math.PI * 2);
      const grain = noise(x * 0.9, y * 0.9, SIZE * 0.9);
      height[i] = 0.5 + ripple * 0.18 + grain * 0.05;
      tone[i] = 0.47 + ripple * 0.04 + (grain - 0.5) * 0.14;
    }
  splat(height, tone, 160, [1, 2.2], 0.75, [-0.18, -0.05], 42);
}

/** The four surfaces as one array texture, with mipmaps */
export function groundTextures(): THREE.DataArrayTexture {
  const makers = [grass, soil, rock, sand];
  const strength = [3.4, 2.6, 3.2, 1.6];
  const data = new Uint8Array(SIZE * SIZE * 4 * makers.length);
  makers.forEach((make, layer) => {
    const height = new Float32Array(SIZE * SIZE);
    const tone = new Float32Array(SIZE * SIZE).fill(0.5);
    make(height, tone);
    const at = (x: number, y: number) =>
      height[
        (((y % SIZE) + SIZE) % SIZE) * SIZE + (((x % SIZE) + SIZE) % SIZE)
      ];
    for (let y = 0; y < SIZE; y += 1)
      for (let x = 0; x < SIZE; x += 1) {
        const i = y * SIZE + x;
        const nx = (at(x - 1, y) - at(x + 1, y)) * strength[layer];
        const nz = (at(x, y - 1) - at(x, y + 1)) * strength[layer];
        const l = Math.hypot(nx, 1, nz);
        const o = (layer * SIZE * SIZE + i) * 4;
        data[o] = Math.round((nx / l) * 127.5 + 127.5);
        data[o + 1] = Math.round((nz / l) * 127.5 + 127.5);
        data[o + 2] = Math.round(Math.min(1, Math.max(0, tone[i])) * 255);
        data[o + 3] = Math.round(Math.min(1, Math.max(0, height[i])) * 255);
      }
  });
  const texture = new THREE.DataArrayTexture(data, SIZE, SIZE, makers.length);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}
