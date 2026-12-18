import * as THREE from 'three';

import { type Card, grow, seeded } from './hair';
import { MOUTH_HALF, MOUTH_Y, faceOf, sculptHead } from './head';
import type { FacialHair } from './spec';

/**
 * A beard or a moustache as cards (see hair.ts), grown on the face itself:
 * rooted where a beard grows, combed down the way it grows, lying on the
 * skin in a dense layer with fuller, freer ones over it. Under them the
 * skin is painted with the hair's stubble (see headMaterial), so no skin
 * shows through. All at k = 1, scaled with the head.
 */

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const smooth01 = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

type Field = (x: number, y: number, z: number) => number;

/** Marches a ray to a surface; null if it misses */
function hit(field: Field, from: THREE.Vector3, dir: THREE.Vector3) {
  const p = from.clone();
  for (let i = 0; i < 48; i += 1) {
    const d = field(p.x, p.y, p.z);
    if (Math.abs(d) < 0.0002) return p;
    if (d > 0.2) return null;
    p.addScaledVector(dir, d * 0.9);
  }
  return null;
}

/**
 * Where a beard grows, 0 to 1: the jaw and chin, up the cheeks to a line
 * from the sideburns to the moustache, under the jaw to the throat's top;
 * the lips clear. The same lines as the stubble's paint
 */
function beardMask(p: THREE.Vector3, w: number) {
  const cheek = 0.106 - 0.7 * p.x - p.y;
  const ear = p.x - 0.002 + 0.35 * (p.y - 0.05);
  const throat = p.y + 0.045 + 0.5 * (p.x - 0.05);
  const lips =
    1 -
    smooth01((0.0075 - Math.abs(p.y - MOUTH_Y)) / 0.002) *
      smooth01((w + 0.002 - Math.abs(p.z)) / 0.003) *
      smooth01((p.x - 0.088) / 0.006);
  return (
    smooth01(cheek / 0.014) *
    smooth01(ear / 0.008) *
    smooth01(throat / 0.012) *
    lips
  );
}

/** The upper lip, from under the nose to the lip's edge, 0 to 1 */
function moustacheMask(p: THREE.Vector3, w: number) {
  const a = Math.min(1.4, Math.abs(p.z) / w);
  const bottom = MOUTH_Y + 0.0045 - 0.005 * a * a;
  const top = MOUTH_Y + 0.0165 - 0.006 * a * a;
  return (
    smooth01((p.y - bottom) / 0.0015) *
    smooth01((top - p.y) / 0.003) *
    smooth01((w + 0.005 - Math.abs(p.z)) / 0.004) *
    smooth01((p.x - 0.09) / 0.006)
  );
}

/** The cards of a moustache or a beard on a face */
export function facialHairCards(kind: FacialHair, index: number): Card[] {
  if (kind === 'none' || kind === 'stubble') return [];
  const f = faceOf(index);
  const w = MOUTH_HALF * f.mouth;
  const head = sculptHead(index, 1, [-0.03, -0.09, 0], 1, false);
  const field: Field = (x, y, z) => head.distance(x, y, z);
  const rand = seeded(5 + index);
  const cards: Card[] = [];

  // Roots: rays at the face from in front (the cheeks, the chin, the lip)
  // and from below (under the jaw)
  const roots: THREE.Vector3[] = [];
  const tries = kind === 'beard' ? 6400 : 1400;
  for (let i = 0; i < tries; i += 1) {
    // A quarter of a beard's rays on the upper lip: its moustache is as
    // dense as a moustache alone
    const pick = rand();
    const onLip = kind === 'moustache' || pick < 0.22;
    const below = !onLip && pick < 0.45;
    // From the side, for the cheeks back to the sideburns
    const side = !onLip && pick > 0.78;
    const s = rand() < 0.5 ? 1 : -1;
    const from = below
      ? V(-0.02 + rand() * 0.13, -0.09, (rand() - 0.5) * 0.15)
      : side
        ? V(-0.02 + rand() * 0.1, -0.03 + rand() * 0.12, s * 0.16)
        : onLip
          ? V(0.16, MOUTH_Y + rand() * 0.02, (rand() - 0.5) * 2.4 * w)
          : V(0.16, -0.05 + rand() * 0.13, (rand() - 0.5) * 0.17);
    // Rays from in front aimed a little inwards, to reach the cheeks
    const dir = below
      ? V(0, 1, 0)
      : side
        ? V(0, 0, -s)
        : V(-1, 0, -from.z * 3).normalize();
    const p = hit(field, from, dir);
    if (p) roots.push(p);
  }

  const lip = (p: THREE.Vector3) => moustacheMask(p, w);
  const chin = (p: THREE.Vector3) => beardMask(p, w) * (1 - 0.85 * lip(p));
  const comb = (p: THREE.Vector3, n: THREE.Vector3) => {
    // Down, a little forward off the chin and out over the cheeks; under
    // the jaw, back towards the throat, as it lies there
    const under = smooth01((-n.y - 0.3) / 0.5);
    return V(0.25, -1, 0.18 * Math.sign(p.z)).lerp(V(-1, -0.4, 0), under);
  };
  const combLip = (p: THREE.Vector3) =>
    // Down and out from the middle of the lip
    V(0.3, -1, (0.9 * p.z) / w);

  const layers =
    kind === 'beard'
      ? [
          {
            mask: chin,
            comb,
            count: 1,
            width: 0.011,
            length: 0.012,
            lift: [0.0008, 0.003],
            variant: 0,
            layer: 0.3,
          },
          {
            mask: chin,
            comb,
            count: 0.75,
            width: 0.009,
            length: 0.017,
            lift: [0.003, 0.008],
            variant: 1,
            layer: 0.65,
          },
          {
            mask: chin,
            comb,
            count: 0.5,
            width: 0.008,
            length: 0.02,
            lift: [0.006, 0.012],
            variant: 2,
            layer: 1,
          },
          {
            mask: lip,
            comb: combLip,
            count: 1,
            width: 0.007,
            length: 0.011,
            lift: [0.0008, 0.003],
            variant: 0,
            layer: 0.35,
          },
          {
            mask: lip,
            comb: combLip,
            count: 0.8,
            width: 0.006,
            length: 0.013,
            lift: [0.002, 0.005],
            variant: 1,
            layer: 1,
          },
        ]
      : [
          {
            mask: lip,
            comb: combLip,
            count: 1,
            width: 0.007,
            length: 0.011,
            lift: [0.0008, 0.003],
            variant: 0,
            layer: 0.35,
          },
          {
            mask: lip,
            comb: combLip,
            count: 0.8,
            width: 0.006,
            length: 0.013,
            lift: [0.002, 0.005],
            variant: 1,
            layer: 1,
          },
        ];

  for (const l of layers) {
    for (const root of roots) {
      const m = l.mask(root);
      if (m < 0.05 || rand() > m * m * l.count) continue;
      // Fuller under the chin, short at the edges where it thins out
      const underChin =
        smooth01((0.012 - root.y) / 0.03) * (l.mask === lip ? 0 : 1);
      let length =
        l.length *
        (0.55 + 0.45 * m) *
        (1 + 0.6 * underChin) *
        (0.8 + 0.4 * rand());
      // A moustache over the lip's edge, never over the mouth
      if (l.mask === lip)
        length = Math.min(length, (root.y - MOUTH_Y + 0.001) * 1.2);
      if (length < 0.003) continue;
      const guide = grow(root, {
        surface: field,
        comb: l.comb,
        length,
        segments: 5,
        lift: (t) => l.lift[0] + (l.lift[1] - l.lift[0]) * t * m,
      });
      // At its edges, where it thins out, a few fine wisps rather than
      // whole clumps: no stepped line up the cheeks
      const edge = m < 0.9;
      cards.push({
        ...guide,
        width: l.width * (0.8 + 0.4 * rand()) * (edge ? 0.6 : 1),
        variant: edge ? 2 : l.variant,
        layer: l.layer,
        twist: (rand() - 0.5) * 0.5,
        fade: edge ? 0.006 : 0.003,
      });
    }
  }
  return cards;
}
