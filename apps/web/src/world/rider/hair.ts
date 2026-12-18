import * as THREE from 'three';

import { helmetVolume } from './gear';
import { scalpDistance } from './head';
import type { HelmetStyle } from './spec';

/**
 * Hair as games draw it: cards. Each card is a narrow strip laid along a
 * guide over the scalp, textured with a clump of strands whose gaps are
 * transparent. A few hundred of them, in layers, read as a head of hair
 * for a few thousand triangles, where a sculpted mass reads as clay.
 *
 * The strands' texture is computed, not drawn: an atlas of clumps (dense,
 * medium, sparse wisps, waves), white on transparent, tinted by the hair's
 * colour. Its transparency goes through alpha to coverage, so the cards
 * need no sorting and their edges are as soft as the multisampling allows.
 * They are lit as hair is: by the outward normal of the head they cover,
 * not their own, and with Kajiya and Kay's highlights along the strands.
 *
 * Guides are grown in the head's frame at k = 1, then scaled.
 */

// The strands' atlas ---------------------------------------------------------

const ATLAS_W = 256;
const ATLAS_H = 512;
/** Columns of the atlas: dense clump, medium, sparse wisps, waves */
export const VARIANTS = 4;

/** A small seeded generator: the same head of hair every time */
export function seeded(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let atlas: THREE.DataTexture | null = null;

/**
 * The atlas: in each column, strands from the root (v = 0) to their tips,
 * of different lengths, drawing together towards the tip as hair clumps,
 * thinning to a point. Brightness varies strand by strand, so a clump is
 * not one flat colour
 */
export function strandAtlas(): THREE.DataTexture {
  if (atlas) return atlas;
  const data = new Uint8Array(ATLAS_W * ATLAS_H * 4);
  const cover = new Float32Array(ATLAS_W * ATLAS_H);
  const shade = new Float32Array(ATLAS_W * ATLAS_H);
  const column = ATLAS_W / VARIANTS;
  const rand = seeded(7);
  // The dense column is nearly solid: the bottom layer of a head of hair,
  // which no scalp should show through
  const counts = [16, 10, 6, 10];
  for (let c = 0; c < VARIANTS; c += 1) {
    const x0 = c * column;
    for (let s = 0; s < counts[c]; s += 1) {
      const start = 4 + rand() * (column - 8);
      const length = c === 2 ? 0.55 + rand() * 0.45 : 0.78 + rand() * 0.22;
      // All from the root: a late start is a fraction of a card's length,
      // centimetres on long hair, which left its parting bare
      const root = rand() * 0.008;
      // Broad locks rather than fine strands: drawn, not photographed
      const width = c === 0 ? 3.2 + rand() * 1.6 : 2.4 + rand() * 1.4;
      const bright = 0.84 + rand() * 0.16;
      const drift = (rand() - 0.5) * 6;
      const wave = c === 3 ? 3 + rand() * 2.5 : 0.6 * rand();
      const cycles = c === 3 ? 2.2 + rand() * 0.8 : 1 + rand();
      const phase = rand() * Math.PI * 2;
      // Clumped: the strands gather towards the column's middle at the tip
      const clump = c === 2 ? 0.3 : 0.45;
      for (let y = Math.floor(root * ATLAS_H); y < length * ATLAS_H; y += 1) {
        const t = y / ATLAS_H;
        const u = (t - root) / Math.max(1e-3, length - root);
        const taper = 1 - smooth((u - 0.6) / 0.4);
        const centre =
          start +
          (column / 2 - start) * clump * Math.pow(u, 1.5) +
          drift * u +
          wave * Math.sin(phase + cycles * Math.PI * 2 * t);
        const w = width * (0.35 + 0.65 * taper);
        for (let dx = -3; dx <= 3; dx += 1) {
          const x = Math.round(centre) + dx;
          if (x < 2 || x > column - 3) continue;
          const a = Math.max(0, Math.min(1, w + 0.5 - Math.abs(x - centre)));
          if (a <= 0) continue;
          const i = y * ATLAS_W + x0 + x;
          if (a > cover[i]) {
            shade[i] = bright * (0.85 + 0.15 * taper);
            cover[i] = a;
          }
        }
      }
    }
  }
  for (let i = 0; i < cover.length; i += 1) {
    const b = Math.round(255 * (cover[i] > 0 ? shade[i] : 0.7));
    data[i * 4] = b;
    data[i * 4 + 1] = b;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = Math.round(255 * cover[i]);
  }
  const texture = new THREE.DataTexture(data, ATLAS_W, ATLAS_H);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  atlas = texture;
  return texture;
}

const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

// Cards ------------------------------------------------------------------

export interface Card {
  /** Along the strand, root first, k = 1 */
  points: THREE.Vector3[];
  /** At each point, the outward normal it is lit by */
  normals: THREE.Vector3[];
  /** Width at the root, m (k = 1) */
  width: number;
  /** Which column of the atlas */
  variant: number;
  /** 0 the innermost layer, shaded darker, to 1 the outermost */
  layer: number;
  /** Turned about the strand off the surface, rad */
  twist?: number;
  /** Width at the tip over the root's */
  tip?: number;
  /** How far it fades in from its root, m (k = 1) */
  fade?: number;
}

/**
 * Fewer cards, each wider, covering the same: for a rider seen from afar.
 * `keep` of them stay (evenly, so no patch goes bare)
 */
export function thinCards(cards: Card[], keep: number): Card[] {
  if (keep >= 1) return cards;
  const step = 1 / keep;
  const out: Card[] = [];
  for (let i = 0; i < cards.length; i += step) {
    const card = cards[Math.floor(i)];
    out.push({ ...card, width: card.width * Math.sqrt(step) });
  }
  return out;
}

/** The cards as one geometry, scaled by k */
export function cardGeometry(cards: Card[], k: number, seed = 3) {
  const rand = seeded(seed);
  const positions: number[] = [];
  const normals: number[] = [];
  const strands: number[] = [];
  const uvs: number[] = [];
  const shades: number[] = [];
  const indices: number[] = [];
  const t = new THREE.Vector3();
  const side = new THREE.Vector3();
  for (const card of cards) {
    const n = card.points.length;
    if (n < 2) continue;
    const base = positions.length / 3;
    const u0 = (card.variant + 0.02) / VARIANTS;
    const u1 = (card.variant + 0.98) / VARIANTS;
    const own = rand();
    const twist = card.twist ?? 0;
    // How far along it fades in from its root: 6 mm, whatever its length
    let length = 0;
    for (let i = 1; i < n; i += 1)
      length += card.points[i].distanceTo(card.points[i - 1]);
    const fade = Math.min(0.35, (card.fade ?? 0.006) / Math.max(length, 1e-4));
    for (let i = 0; i < n; i += 1) {
      const p = card.points[i];
      const nrm = card.normals[i];
      t.copy(card.points[Math.min(n - 1, i + 1)])
        .sub(card.points[Math.max(0, i - 1)])
        .normalize();
      side.crossVectors(t, nrm).normalize();
      if (twist) side.applyAxisAngle(t, twist);
      const v = i / (n - 1);
      const half = (card.width * (1 + ((card.tip ?? 0.7) - 1) * v)) / 2;
      for (const s of [-1, 1]) {
        positions.push(
          (p.x + side.x * half * s) * k,
          (p.y + side.y * half * s) * k,
          (p.z + side.z * half * s) * k,
        );
        normals.push(nrm.x, nrm.y, nrm.z);
        strands.push(t.x, t.y, t.z);
        uvs.push(s < 0 ? u0 : u1, v);
        shades.push(own, card.layer, fade);
      }
    }
    for (let i = 0; i + 1 < n; i += 1) {
      const a = base + i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('strand', new THREE.Float32BufferAttribute(strands, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('shade', new THREE.Float32BufferAttribute(shades, 3));
  g.setIndex(indices);
  g.computeBoundingSphere();
  return g;
}

/**
 * Hair's material: the atlas's strands tinted by the hair's colour, darker
 * at the roots and in the inner layers, with two highlights along the
 * strands (Kajiya and Kay): a white one shifted towards the tips and a
 * broader one in the hair's own colour, shifted towards the roots
 */
export function hairCardMaterial(hex: number) {
  const colour = new THREE.Color(hex);
  const material = new THREE.MeshPhysicalMaterial({
    color: colour,
    map: strandAtlas(),
    // Its shine is the strands' (below), not a plastic's: a surface's
    // own, at grazing angles, turned the hair grey
    specularIntensity: 0,
    roughness: 0.85,
    metalness: 0,
    envMapIntensity: 0.6,
    side: THREE.DoubleSide,
    alphaTest: 0.45,
    alphaToCoverage: true,
  });
  const uniforms = { uHairTint: { value: colour.clone() } };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec3 strand;
attribute vec3 shade;
varying vec3 vStrand;
varying vec3 vShade;
varying float vAlong;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vStrand = normalize(normalMatrix * strand);
vShade = shade;
vAlong = uv.y;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uHairTint;
varying vec3 vStrand;
varying vec3 vShade;
varying float vAlong;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
// Farther off, the mipmaps average the strands' coverage away: kept up,
// so distant hair stays as full as near hair
{
  vec2 texel = vMapUv * vec2(${ATLAS_W}.0, ${ATLAS_H}.0);
  vec2 dx = dFdx(texel);
  vec2 dy = dFdy(texel);
  float mip = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
  diffuseColor.a *= 1.0 + mip * 0.3;
}
// Each card grows out of the hair under it rather than start on a line
diffuseColor.a *= smoothstep(0.0, vShade.z, vAlong);
// Darker at the roots and deep in the hair, each card a shade apart,
// warmer in the shade: fair hair's darker parts are a warm brown, not olive
diffuseColor.rgb *= mix(vec3(0.62, 0.57, 0.53), vec3(1.0), smoothstep(0.0, 0.6, vAlong)) * mix(vec3(0.62, 0.58, 0.55), vec3(1.0), vShade.y) * (0.88 + 0.24 * vShade.x);`,
      )
      .replace(
        '#include <normal_fragment_begin>',
        // Lit by the head's normal from both sides of a card
        THREE.ShaderChunk.normal_fragment_begin.replace(
          'normal *= faceDirection;',
          '',
        ),
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
{
  // Cel shaded: each light either reaches the hair or not, across a soft
  // terminator, whatever the shadows already took away kept
  vec3 albedo = BRDF_Lambert(diffuseColor.rgb);
  vec3 expected = vec3(0.0);
  vec3 toon = vec3(0.0);
  float band = 0.0;
  vec3 bandLight = vec3(0.0);
  vec3 T = normalize(vStrand);
  // A little apart from lock to lock: one band, its edge broken
  float shift = (vShade.x - 0.5) * 0.12;
  for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
    vec3 L = directionalLights[i].direction;
    vec3 c = directionalLights[i].color;
    float ndl = dot(normal, L);
    expected += c * max(ndl, 0.0);
    toon += c * (0.12 + 0.68 * smoothstep(-0.02, 0.16, ndl));
    // The highlight as a crisp band across the locks, broken lock by
    // lock (Kajiya and Kay's, stepped)
    vec3 H = normalize(L + geometryViewDir);
    vec3 T2 = normalize(T - normal * (0.1 - shift));
    float h = dot(T2, H);
    float s = pow(sqrt(max(0.0, 1.0 - h * h)), 24.0);
    float lit = smoothstep(0.0, 0.2, ndl);
    float b = smoothstep(0.7, 0.78, s) * lit;
    // The light's brightness, not its tint: a blue rim light turned the
    // whole back of the head blue
    bandLight += vec3(dot(c, vec3(0.3, 0.5, 0.2))) * b;
    band = max(band, b);
  }
  vec3 actual = reflectedLight.directDiffuse;
  float shadow = dot(actual, vec3(1.0)) / max(dot(expected * albedo, vec3(1.0)), 1e-4);
  shadow = smoothstep(0.25, 0.6, shadow);
  // A cast shadow is a tone down, not the sky's light alone: that turned
  // fair hair olive
  reflectedLight.directDiffuse = albedo * toon * mix(0.4, 1.0, shadow);
  // The shade side warm and saturated, as a painter has it
  reflectedLight.indirectDiffuse *= vec3(1.04, 0.97, 0.94);
  // Only where the texture has a lock: none in its gaps
  float locks = smoothstep(0.6, 0.85, sampledDiffuseColor.r);
  reflectedLight.directSpecular += bandLight * shadow * locks * 0.06 * mix(uHairTint, vec3(1.0), 0.35);
}
#endif`,
      );
  };
  material.customProgramCacheKey = () => 'rider-hair-cards';
  return material;
}

// Growing guides ---------------------------------------------------------

type Scalar = (x: number, y: number, z: number) => number;

const gradient = (f: Scalar, p: THREE.Vector3, out = new THREE.Vector3()) => {
  const e = 0.0004;
  return out
    .set(
      f(p.x + e, p.y, p.z) - f(p.x - e, p.y, p.z),
      f(p.x, p.y + e, p.z) - f(p.x, p.y - e, p.z),
      f(p.x, p.y, p.z + e) - f(p.x, p.y, p.z - e),
    )
    .normalize();
};

export interface Growth {
  /** The surface the hair lies on: distance, m */
  surface: Scalar;
  /** The direction it is combed at a point, before it is laid flat */
  comb: (p: THREE.Vector3, n: THREE.Vector3, t: number) => THREE.Vector3;
  length: number;
  segments: number;
  /** Its height over the surface along it, m */
  lift: (t: number) => number;
  /**
   * From 0 lying on the surface to 1 only kept off it: how far along it
   * falls free (long hair hanging past the skull)
   */
  free?: (t: number, p: THREE.Vector3) => number;
  /** What hanging hair is kept off (the neck, the face), else the surface */
  collide?: Scalar;
  /**
   * How far behind its root it starts, m: hair combed apart (a parting, a
   * crown) would leave a bare line between its roots
   */
  behind?: number;
}

/** A guide grown from a root over a surface, with its normals */
export function grow(root: THREE.Vector3, g: Growth) {
  const points: THREE.Vector3[] = [];
  const normals: THREE.Vector3[] = [];
  const p = root.clone();
  const n = new THREE.Vector3();
  const c = new THREE.Vector3();
  const step = g.length / g.segments;
  const collide = g.collide ?? g.surface;
  // Onto the surface at the root's height
  gradient(g.surface, p, n);
  p.addScaledVector(n, g.lift(0) - g.surface(p.x, p.y, p.z));
  if (g.behind) {
    const d = g.comb(p, n, 0).clone();
    d.addScaledVector(n, -d.dot(n)).normalize();
    p.addScaledVector(d, -g.behind);
    gradient(g.surface, p, n);
    p.addScaledVector(n, g.lift(0) - g.surface(p.x, p.y, p.z));
  }
  for (let i = 0; i <= g.segments; i += 1) {
    const t = i / g.segments;
    const free = g.free ? g.free(t, p) : 0;
    gradient(g.surface, p, n);
    // Lit, where it hangs free, as the outside of the fall of hair
    if (free > 0) {
      gradient(collide, p, c);
      // Out from the fall of hair, level: where the neck's, the ears' and
      // the skull's surfaces meet, their normals turned it inwards and down
      // into the shade
      c.y = Math.max(c.y, 0);
      c.x += 0.0001;
      c.normalize();
      n.lerp(c, free);
      n.y = Math.max(n.y, -0.1);
      n.normalize();
    }
    points.push(p.clone());
    normals.push(n.clone());
    if (i === g.segments) break;
    const d = g.comb(p, n, t).clone();
    // Laid flat on the surface, unless hanging free
    d.addScaledVector(n, -d.dot(n) * (1 - free)).normalize();
    p.addScaledVector(d, step);
    const target = g.lift((i + 1) / g.segments);
    // Pulled onto its height over the scalp while it lies on it
    const off = g.surface(p.x, p.y, p.z) - target;
    gradient(g.surface, p, n);
    if (off < 0) p.addScaledVector(n, -off);
    else p.addScaledVector(n, -off * (1 - free));
    // And never through what it hangs past
    const gap = collide(p.x, p.y, p.z) - target;
    if (gap < 0) p.addScaledVector(gradient(collide, p, c), -gap);
  }
  return { points, normals };
}

/**
 * Cuts a guide where a helmet covers it: what is left is the longest run
 * outside the helmet (hair coming out from under its rim)
 */
function clipToHelmet(
  guide: { points: THREE.Vector3[]; normals: THREE.Vector3[] },
  inside: Scalar | null,
) {
  if (!inside) return guide;
  let best: [number, number] = [0, -1];
  let start = -1;
  for (let i = 0; i <= guide.points.length; i += 1) {
    const p = guide.points[i];
    const out = p && inside(p.x, p.y, p.z) > 0.002;
    if (out && start < 0) start = i;
    if (!out && start >= 0) {
      if (i - start > best[1] - best[0]) best = [start, i];
      start = -1;
    }
  }
  return {
    points: guide.points.slice(best[0], best[1]),
    normals: guide.normals.slice(best[0], best[1]),
  };
}

/** Directions spread evenly over a sphere: roots over the scalp */
function spread(count: number, rand: () => number) {
  const out: THREE.Vector3[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i += 1) {
    const y = 1 - (2 * (i + 0.5)) / count;
    const r = Math.sqrt(1 - y * y);
    const a = golden * i + rand() * 0.3;
    out.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
  }
  return out;
}

// Styles -----------------------------------------------------------------

/** The cranium's centre and radii (see head.ts's `cranium`), k = 1 */
const SKULL_C = new THREE.Vector3(-0.004, 0.11, 0);
const SKULL_R = new THREE.Vector3(0.106, 0.099, 0.083);
/** The crown, where hair whorls from */
const CROWN = new THREE.Vector3(-0.05, 0.2, 0.012);

/** A root on the scalp in a direction from the skull's centre */
const onScalp = (d: THREE.Vector3) =>
  new THREE.Vector3(
    SKULL_C.x + d.x * SKULL_R.x,
    SKULL_C.y + d.y * SKULL_R.y,
    SKULL_C.z + d.z * SKULL_R.z,
  );

export interface ScalpHair {
  /** Where the cards' hair starts: above the hairline, or above a fade */
  above: (p: THREE.Vector3) => number;
  layers: {
    count: number;
    width: number;
    variant: (r: () => number) => number;
    twist: number;
    layer: number;
    /** How likely a root is kept, 0 to 1: sparser towards an edge */
    keep?: (root: THREE.Vector3) => number;
    /** How far its cards fade in from their roots, m */
    fade?: number;
    growth: (root: THREE.Vector3, r: () => number) => Growth;
  }[];
  /** Cards not rooted on the scalp: a ponytail's tail, a bun */
  extra?: (rand: () => number) => Card[];
  /**
   * Fine short hairs along where the hair starts (the hairline, a fade's
   * top), so it begins softly rather than on a line: how many, how long
   */
  edge?: { count: number; length: number };
}

/** Grows a style's cards over the scalp, cut back under a helmet */
export function scalpCards(
  style: ScalpHair,
  helmet: HelmetStyle,
  seed = 11,
): Card[] {
  const rand = seeded(seed);
  const volume = helmetVolume(helmet, 1);
  const inside = volume ? volume.distance : null;
  const cards: Card[] = [];
  for (const layer of style.layers) {
    // Roots spread over the whole skull, kept where hair grows
    const tries = spread(Math.round(layer.count * 2.6), rand);
    for (const d of tries) {
      const root = onScalp(d);
      if (style.above(root) < 0) continue;
      if (layer.keep && rand() > layer.keep(root)) continue;
      const guide = clipToHelmet(grow(root, layer.growth(root, rand)), inside);
      if (guide.points.length < 3) continue;
      cards.push({
        ...guide,
        width: layer.width * (0.8 + 0.4 * rand()),
        variant: layer.variant(rand),
        layer: layer.layer,
        twist: (rand() - 0.5) * 2 * layer.twist,
        fade: layer.fade,
      });
    }
  }
  if (style.edge && style.layers.length) {
    const first = style.layers[0];
    const tries = spread(style.edge.count * 40, rand);
    let made = 0;
    for (const d of tries) {
      if (made >= style.edge.count) break;
      const root = onScalp(d);
      const above = style.above(root);
      // From a little below where the hair starts to just above it
      if (above < -0.003 || above > 0.006) continue;
      const growth = first.growth(root, rand);
      const length = style.edge.length * (0.6 + 0.8 * rand());
      const guide = clipToHelmet(
        grow(root, {
          ...growth,
          behind: 0,
          length,
          segments: 4,
          lift: (t) => 0.0004 + 0.0012 * t,
        }),
        inside,
      );
      if (guide.points.length < 3) continue;
      made += 1;
      cards.push({
        ...guide,
        width: 0.009 * (0.7 + 0.6 * rand()),
        variant: 2,
        layer: 0.7,
        fade: 0.001,
      });
    }
  }
  if (style.extra)
    for (const card of style.extra(rand)) {
      const guide = clipToHelmet(card, inside);
      if (guide.points.length >= 3) cards.push({ ...card, ...guide });
    }
  return cards;
}

/**
 * Cards round a curve, like hair gathered into a tail: each at an angle
 * round it and a distance from it (`radius` along it), lying along it and
 * lit as the outside of the bundle
 */
export function bundle(o: {
  axis: THREE.Vector3[];
  radius: (t: number) => number;
  count: number;
  width: number;
  variant: (r: () => number) => number;
  layer: number;
  /** Spread off the axis, 0 to 1, varying from card to card */
  depth: [number, number];
  rand: () => number;
}): Card[] {
  const n = o.axis.length;
  const tangent = (i: number) =>
    o.axis[Math.min(n - 1, i + 1)]
      .clone()
      .sub(o.axis[Math.max(0, i - 1)])
      .normalize();
  // A frame carried along the axis without twisting
  const frames: THREE.Vector3[][] = [];
  let u = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i < n; i += 1) {
    const t = tangent(i);
    u = u.clone().addScaledVector(t, -u.dot(t)).normalize();
    frames.push([u, new THREE.Vector3().crossVectors(t, u)]);
  }
  const cards: Card[] = [];
  for (let c = 0; c < o.count; c += 1) {
    const angle = o.rand() * Math.PI * 2;
    const wobble = (o.rand() - 0.5) * 0.6;
    const depth = o.depth[0] + (o.depth[1] - o.depth[0]) * o.rand();
    const points: THREE.Vector3[] = [];
    const normals: THREE.Vector3[] = [];
    for (let i = 0; i < n; i += 1) {
      const t = i / (n - 1);
      const a = angle + wobble * t;
      const [e1, e2] = frames[i];
      const out = e1
        .clone()
        .multiplyScalar(Math.cos(a))
        .addScaledVector(e2, Math.sin(a));
      points.push(o.axis[i].clone().addScaledVector(out, o.radius(t) * depth));
      normals.push(out);
    }
    cards.push({
      points,
      normals,
      width: o.width * (0.8 + 0.4 * o.rand()),
      variant: o.variant(o.rand),
      layer: o.layer * (0.6 + 0.4 * depth),
      fade: 0.002,
    });
  }
  return cards;
}

/** Points along a cubic Bézier curve */
export function bezier(
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  d: THREE.Vector3,
  count: number,
) {
  return Array.from({ length: count }, (_, i) => {
    const t = i / (count - 1);
    const s = 1 - t;
    return a
      .clone()
      .multiplyScalar(s * s * s)
      .addScaledVector(b, 3 * s * s * t)
      .addScaledVector(c, 3 * s * t * t)
      .addScaledVector(d, t * t * t);
  });
}

export { CROWN, SKULL_C, SKULL_R, onScalp, smooth, scalpDistance, spread };
