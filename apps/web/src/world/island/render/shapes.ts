import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * The modelling toolkit of the island's models: soft lumps, tapered limbs,
 * lathed and lofted shapes, and painting by vertex colour. Every model is
 * built from these, which keeps the family coherent: the same roundness,
 * the same light from above, the same palette.
 *
 * Conventions: geometries come out non-indexed with a `color` attribute and
 * a `uv` attribute (zeros when unused), so any two can be merged.
 */

export const srgb = (hex: number) =>
  new THREE.Color().setHex(hex, THREE.SRGBColorSpace);

export type Random = () => number;

/** 3D value noise from a hash: a few ALU, enough to dent a shape */
export function noise3(x: number, y: number, z: number): number {
  const hash = (i: number, j: number, k: number) => {
    const h = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453;
    return h - Math.floor(h);
  };
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fy = y - yi;
  const fz = z - zi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const w = fz * fz * (3 - 2 * fz);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (i: number, j: number, k: number) => hash(xi + i, yi + j, zi + k);
  return (
    lerp(
      lerp(lerp(c(0, 0, 0), c(1, 0, 0), u), lerp(c(0, 1, 0), c(1, 1, 0), u), v),
      lerp(lerp(c(0, 0, 1), c(1, 0, 1), u), lerp(c(0, 1, 1), c(1, 1, 1), u), v),
      w,
    ) *
      2 -
    1
  );
}

/** Ready to merge: non-indexed, with a uv attribute */
export function finish(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (!flat.getAttribute('uv'))
    flat.setAttribute(
      'uv',
      new THREE.BufferAttribute(
        new Float32Array(flat.getAttribute('position').count * 2),
        2,
      ),
    );
  if (!flat.getAttribute('normal')) flat.computeVertexNormals();
  return flat;
}

export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return mergeGeometries(parts.map(finish))!;
}

/** One colour on every vertex */
export function fill(geometry: THREE.BufferGeometry, colour: THREE.Color) {
  const g = finish(geometry);
  const count = g.getAttribute('position').count;
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1)
    colours.set([colour.r, colour.g, colour.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return g;
}

/**
 * Paints by height and by how far out a vertex sits: shade at the bottom
 * and deep inside, light at the top and the rim, a warmer cast on the
 * sun's side. The cartoon look of the crowns comes from this gradient.
 */
export function shade(
  geometry: THREE.BufferGeometry,
  dark: THREE.Color,
  light: THREE.Color,
  options: {
    random?: Random;
    jitter?: number;
    perFace?: boolean;
    warm?: number;
  } = {},
) {
  const g = finish(geometry);
  g.computeBoundingBox();
  const box = g.boundingBox!;
  const centre = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const radius = Math.max(1e-3, size.length() / 2);
  const positions = g.getAttribute('position');
  const colours = new Float32Array(positions.count * 3);
  const colour = new THREE.Color();
  const warmCast = new THREE.Color(1.08, 1.02, 0.86);
  const v = new THREE.Vector3();
  const jitter = options.jitter ?? 0.1;
  const random = options.random ?? Math.random;
  const step = options.perFace ? 3 : 1;
  for (let i = 0; i < positions.count; i += step) {
    v.fromBufferAttribute(positions, i);
    if (options.perFace) {
      v.add(new THREE.Vector3().fromBufferAttribute(positions, i + 1));
      v.add(new THREE.Vector3().fromBufferAttribute(positions, i + 2));
      v.divideScalar(3);
    }
    const up = (v.y - box.min.y) / Math.max(1e-3, size.y);
    const out = v.clone().sub(centre).length() / radius;
    const t = Math.min(
      1,
      Math.max(0, up * 0.65 + out * 0.45 - 0.1 + (random() - 0.5) * jitter),
    );
    colour.copy(dark).lerp(light, t);
    // The south-east side catches the afternoon sun a little warmer
    const sunSide = Math.max(0, (v.x - centre.x + v.z - centre.z) / radius);
    colour.lerp(
      colour.clone().multiply(warmCast),
      sunSide * (options.warm ?? 0.5),
    );
    for (let k = 0; k < step; k += 1)
      colours.set([colour.r, colour.g, colour.b], (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return g;
}

/**
 * A soft lump: an icosphere pushed in and out by noise, smooth-shaded. The
 * crowns, bushes and clouds of the island are piles of these.
 */
export function lump(
  radius: number,
  detail: number,
  wobble: number,
  seed: number,
  frequency = 1.6,
): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(radius, detail);
  const positions = geometry.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < positions.count; i += 1) {
    v.fromBufferAttribute(positions, i);
    const n = v.clone().normalize();
    const d =
      noise3(n.x * frequency + seed, n.y * frequency, n.z * frequency) * 0.7 +
      noise3(
        n.x * frequency * 2.3,
        n.y * frequency * 2.3 + seed,
        n.z * frequency * 2.3,
      ) *
        0.3;
    v.multiplyScalar(1 + d * wobble);
    positions.setXYZ(i, v.x, v.y, v.z);
  }
  // Shared vertices: one normal each, smooth across the lump
  geometry.deleteAttribute('normal');
  geometry.deleteAttribute('uv');
  const merged = mergeVertices(geometry);
  merged.computeVertexNormals();
  return merged;
}

/** Welds coincident vertices so normals smooth across faces */
export function mergeVertices(
  geometry: THREE.BufferGeometry,
): THREE.BufferGeometry {
  const positions = geometry.getAttribute('position');
  const keys = new Map<string, number>();
  const unique: number[] = [];
  const index: number[] = [];
  const source = geometry.index;
  const count = source ? source.count : positions.count;
  for (let i = 0; i < count; i += 1) {
    const vi = source ? source.getX(i) : i;
    const key = `${positions.getX(vi).toFixed(4)},${positions.getY(vi).toFixed(4)},${positions.getZ(vi).toFixed(4)}`;
    let at = keys.get(key);
    if (at === undefined) {
      at = unique.length / 3;
      keys.set(key, at);
      unique.push(positions.getX(vi), positions.getY(vi), positions.getZ(vi));
    }
    index.push(at);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(unique, 3));
  out.setIndex(index);
  return out;
}

/** Faceted normals: one per face, the low-poly look of stone and wood */
export function facet(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  flat.deleteAttribute('normal');
  flat.computeVertexNormals();
  return flat;
}

/**
 * A limb from `a` to `b`: a tapered cylinder, gently bent by `bend` at its
 * middle. Trunks and branches.
 */
export function limb(
  a: THREE.Vector3,
  b: THREE.Vector3,
  r0: number,
  r1: number,
  segments = 7,
  bend = new THREE.Vector3(),
): THREE.BufferGeometry {
  const rings = 4;
  const length = a.distanceTo(b);
  const geometry = new THREE.CylinderGeometry(
    r1,
    r0,
    length,
    segments,
    rings,
    true,
  );
  geometry.translate(0, length / 2, 0);
  const positions = geometry.getAttribute('position');
  for (let i = 0; i < positions.count; i += 1) {
    const t = positions.getY(i) / length;
    const s = Math.sin(t * Math.PI);
    positions.setXYZ(
      i,
      positions.getX(i) + bend.x * s,
      positions.getY(i) + bend.y * s,
      positions.getZ(i) + bend.z * s,
    );
  }
  geometry.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      b.clone().sub(a).normalize(),
    ),
  );
  geometry.translate(a.x, a.y, a.z);
  return geometry;
}

/** A box at a place, its bottom at y */
export function block(
  w: number,
  h: number,
  d: number,
  x = 0,
  y = 0,
  z = 0,
  ry = 0,
): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(w, h, d);
  geometry.rotateY(ry);
  geometry.translate(x, y + h / 2, z);
  return geometry;
}

/** A box with its edges rounded off by a bevel: softer, more cartoon */
export function softBlock(
  w: number,
  h: number,
  d: number,
  bevel: number,
  x = 0,
  y = 0,
  z = 0,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const hw = w / 2 - bevel;
  const hh = h / 2 - bevel;
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.lineTo(-hw, -hh);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.01, d - 2 * bevel),
    bevelEnabled: true,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: 1,
  });
  geometry.translate(x, y + h / 2, z - (d - 2 * bevel) / 2);
  return geometry;
}
