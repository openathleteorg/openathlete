import * as THREE from 'three';

import {
  CROWN,
  type Card,
  type ScalpHair,
  bezier,
  bundle,
  onScalp,
  scalpCards,
  scalpDistance,
  spread,
} from './hair';
import { hairlineAt } from './head';
import type { HairStyle, HelmetStyle } from './spec';

/**
 * Each hair style as cards (see hair.ts): where its hair grows, which way
 * it is combed, how long it is and how far it stands off the scalp, in
 * layers from a dense one lying close to sparser, freer ones over it.
 * Below its cards the scalp is painted with cropped hair of the same
 * colour (see headMaterial), so no skin shows between them and a fade
 * runs out of them into the skin.
 */

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Above a fade's full length, a little below it so the two overlap */
const aboveFade = (p: THREE.Vector3) => {
  const [line, top] = hairlineAt(p.x, p.z);
  // Never below the hairline itself: at the front, where there is no
  // fade, that put roots on the bare forehead
  return p.y - Math.max(line + 0.001, top - 0.008);
};

const smooth01 = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** Smooth noise over the scalp, -1 to 1: hair's whorls and partings */
function swirl(p: THREE.Vector3, scale: number, seed: number) {
  const f = 1 / scale;
  return (
    (Math.sin(p.x * f * 1.7 + seed) * Math.cos(p.z * f * 1.3 - seed * 0.7) +
      0.5 * Math.sin(p.y * f * 2.3 + p.x * f * 0.9 + seed * 1.9)) /
    1.5
  );
}

/** A combing direction turned about the normal by an angle */
const turned = (d: THREE.Vector3, n: THREE.Vector3, angle: number) =>
  d.clone().applyAxisAngle(n, angle);

/**
 * Cropped hair, faded at the sides: forward over the top, down the back
 * and the sides, swept up off the forehead. `length` on top, m; `chaos`
 * how far its clumps stray from the combing; `stand` how far it stands
 * off the scalp at its tips, m
 */
function crop(o: { length: number; chaos: number; stand: number }): ScalpHair {
  const surface = scalpDistance();
  const comb = (p: THREE.Vector3, n: THREE.Vector3) => {
    // Forward over the top, down the back and the sides, outwards a
    // little either side of the middle
    const top = smooth01((n.y - 0.35) / 0.4);
    const back = smooth01((-0.02 - p.x) / 0.05) * (1 - top);
    const d = V(1, 0, 0.5 * Math.sign(p.z) * Math.min(1, Math.abs(p.z) / 0.06))
      .multiplyScalar(top)
      .add(V(-0.3, -1, 0).multiplyScalar(back))
      .add(V(0.15, -1, 0).multiplyScalar((1 - top) * (1 - back)));
    // Up off the forehead from the hairline, then back: never over it
    const front = smooth01((p.x - 0.05) / 0.035);
    d.add(V(-0.8 * front, 1.4 * front, 0));
    // Round the crown the hair whorls instead of parting there
    const whorl = Math.exp(-p.distanceToSquared(CROWN) / 0.0012);
    // Never quite combed straight: clumps turn this way and that
    return turned(
      d.normalize(),
      n,
      o.chaos * swirl(p, 0.022, 1.3) + 1.4 * whorl,
    );
  };
  // How much a root is on top of the head rather than on its sides
  const up = (root: THREE.Vector3) => smooth01((root.y - 0.15) / 0.05);
  // Shorter, and closer to the scalp, as it runs down into the fade
  const grown = (root: THREE.Vector3) => {
    // Only where there is a fade: at the front the hairline is the cut's
    const [line, top] = hairlineAt(root.x, root.z);
    const fade = smooth01((top - line) / 0.012);
    return 1 - fade * (1 - smooth01(aboveFade(root) / 0.03));
  };
  const L = o.length;
  return {
    above: aboveFade,
    edge: { count: 260, length: 0.012 },
    layers: [
      {
        count: 520,
        width: 0.024,
        variant: () => 0,
        twist: 0.1,
        layer: 0.15,
        keep: (root) => 0.35 + 0.65 * grown(root),
        growth: (root, r) => {
          const g = grown(root);
          return {
            surface,
            comb,
            behind: 0.004,
            length: (0.012 + (L * 0.75 - 0.012) * g) * (0.8 + 0.4 * r()),
            segments: 6,
            lift: (t) => 0.0006 + 0.0035 * t * g,
          };
        },
      },
      {
        count: 220,
        width: 0.017,
        variant: (r) => (r() < 0.6 ? 1 : 2),
        twist: 0.35 + o.chaos * 0.4,
        layer: 1,
        keep: (root) => 0.2 + 0.8 * grown(root),
        growth: (root, r) => {
          const g = grown(root);
          return {
            surface,
            comb: (p, n, t) => turned(comb(p, n), n, (r() - 0.5) * o.chaos * t),
            length: (0.012 + (L - 0.012) * g) * (0.8 + 0.4 * r()),
            segments: 6,
            // Standing up on top, lying down the sides
            lift: (t) =>
              (0.002 + o.stand * Math.pow(t, 1.4) * up(root)) * (0.3 + 0.7 * g),
          };
        },
      },
    ],
  };
}

/** A textured crop: a few centimetres on top */
const short = () => crop({ length: 0.034, chaos: 0.4, stand: 0.009 });
/** Longer on top and tousled, every which way */
const messy = () => crop({ length: 0.05, chaos: 1.1, stand: 0.016 });

// What hanging hair falls past, k = 1 -----------------------------------

const ellipsoidAt =
  (c: THREE.Vector3, r: THREE.Vector3) => (x: number, y: number, z: number) => {
    const qx = (x - c.x) / r.x;
    const qy = (y - c.y) / r.y;
    const qz = (z - c.z) / r.z;
    const k0 = Math.sqrt(qx * qx + qy * qy + qz * qz);
    return (k0 - 1) * Math.min(r.x, r.y, r.z);
  };

const capsuleAt =
  (a: THREE.Vector3, b: THREE.Vector3, r: number) =>
  (x: number, y: number, z: number) => {
    const ab = b.clone().sub(a);
    const ap = V(x, y, z).sub(a);
    const t = Math.min(1, Math.max(0, ap.dot(ab) / ab.lengthSq()));
    return ap.sub(ab.multiplyScalar(t)).length() - r;
  };

/** The scalp, the neck, the face and the ears: what long hair hangs past */
function fallingPast() {
  const scalp = scalpDistance();
  const neck = capsuleAt(V(-0.015, 0.03, 0), V(-0.035, -0.22, 0), 0.064);
  const face = ellipsoidAt(V(0.035, 0.05, 0), V(0.085, 0.088, 0.074));
  const ears = [1, -1].map((s) =>
    ellipsoidAt(V(-0.015, 0.073, s * 0.083), V(0.03, 0.04, 0.026)),
  );
  return (x: number, y: number, z: number) =>
    Math.min(
      scalp(x, y, z),
      neck(x, y, z),
      face(x, y, z),
      ears[0](x, y, z),
      ears[1](x, y, z),
    );
}

/** Above the hairline itself: hair with no fade */
const aboveLine = (p: THREE.Vector3) => p.y - (hairlineAt(p.x, p.z)[0] + 0.001);

/**
 * Long hair, parted on one side: from the parting over the skull, swept
 * back from the face and behind the ears, then hanging past the neck to
 * below the jaw
 */
function long(): ScalpHair {
  const surface = scalpDistance();
  const collide = fallingPast();
  const PART = 0.024;
  const free = (_t: number, p: THREE.Vector3) => smooth01((0.11 - p.y) / 0.05);
  const comb = (p: THREE.Vector3, n: THREE.Vector3) => {
    const side = Math.sign(p.z - PART) || 1;
    const top = smooth01((n.y - 0.3) / 0.4);
    // Away from the parting over the top, back and down elsewhere
    const d = V(-0.35, 0, side)
      .multiplyScalar(top)
      .add(V(-0.35, -1, 0.15 * side).multiplyScalar(1 - top));
    // Swept back from the face
    const front = smooth01((p.x - 0.02) / 0.05);
    d.add(V(-1.2 * front, 0, 0.5 * side * front));
    // Hanging: down, and a little out and back
    const f = free(0, p);
    d.lerp(V(-0.2, -1, 0.06 * Math.sign(p.z)), f);
    return turned(d.normalize(), n, 0.15 * swirl(p, 0.03, 2.1) * (1 - f));
  };
  const layer = (o: {
    count: number;
    width: number;
    variant: (r: () => number) => number;
    twist: number;
    layer: number;
    lift: number;
    length: number;
  }) => ({
    ...o,
    // From a parting the hair goes both ways: faded in, its roots would
    // leave the parting bare
    fade: 0.0015,
    growth: (_root: THREE.Vector3, r: () => number) => ({
      surface,
      collide,
      comb,
      free,
      behind: 0.006,
      length: o.length * (0.85 + 0.3 * r()),
      segments: 16,
      // Lying close at the parting, fuller further down
      lift: (t: number) => o.lift * (0.25 + 0.75 * smooth01(t * 4)),
    }),
  });
  return {
    above: aboveLine,
    edge: { count: 260, length: 0.014 },
    layers: [
      layer({
        count: 700,
        width: 0.022,
        variant: () => 0,
        twist: 0.05,
        // Nearly as light as the outer layer: where it ends, a darker
        // band showed through on fair hair
        layer: 0.6,
        lift: 0.006,
        length: 0.29,
      }),
      layer({
        count: 420,
        width: 0.016,
        variant: (r) => (r() < 0.5 ? 1 : 3),
        twist: 0.25,
        layer: 1,
        lift: 0.012,
        length: 0.29,
      }),
    ],
  };
}

/** A point on the scalp in a direction from the skull's centre */
const scalpPoint = (x: number, y: number, z: number) =>
  onScalp(V(x, y, z).normalize());

/** The outward normal of the scalp at a point */
function scalpNormal(p: THREE.Vector3) {
  const f = scalpDistance();
  const e = 0.0004;
  return V(
    f(p.x + e, p.y, p.z) - f(p.x - e, p.y, p.z),
    f(p.x, p.y + e, p.z) - f(p.x, p.y - e, p.z),
    f(p.x, p.y, p.z + e) - f(p.x, p.y, p.z - e),
  ).normalize();
}

/**
 * Hair pulled back tight over the skull to a tie: every lock from where
 * it grows straight to it along the scalp, lying close
 */
function pulledBack(
  tie: THREE.Vector3,
  extra: (rand: () => number) => Card[],
): ScalpHair {
  const surface = scalpDistance();
  const comb = (p: THREE.Vector3) => tie.clone().sub(p);
  const layer = (o: {
    count: number;
    width: number;
    variant: (r: () => number) => number;
    layer: number;
    lift: number;
  }) => ({
    ...o,
    twist: 0.05,
    fade: 0.002,
    growth: (root: THREE.Vector3, r: () => number) => ({
      surface,
      comb,
      behind: 0.004,
      // To the tie, a little short of it or past it
      length: root.distanceTo(tie) * (1.05 + 0.15 * r()),
      segments: 10,
      lift: (t: number) => o.lift * (0.6 + 0.4 * t),
    }),
  });
  return {
    above: aboveLine,
    edge: { count: 260, length: 0.012 },
    layers: [
      layer({
        count: 520,
        width: 0.02,
        variant: () => 0,
        layer: 0.25,
        lift: 0.0022,
      }),
      layer({
        count: 260,
        width: 0.013,
        variant: (r) => (r() < 0.7 ? 1 : 2),
        layer: 1,
        lift: 0.0042,
      }),
    ],
    extra,
  };
}

/** Tied at the back of the head, the tail hanging behind the neck */
function ponytail(helmet: HelmetStyle): ScalpHair {
  // Under a helmet it is tied low, below the rim
  const tie =
    helmet === 'none' ? scalpPoint(-1, 0.15, 0) : scalpPoint(-0.8, -0.72, 0);
  const n = scalpNormal(tie);
  const start = tie.clone().addScaledVector(n, 0.006);
  const axis = bezier(
    start,
    start.clone().add(V(-0.035, 0.004, 0)),
    start.clone().add(V(-0.055, -0.07, 0)),
    start.clone().add(V(-0.04, -0.17, 0)),
    16,
  );
  const radius = (t: number) =>
    0.015 * (1 - 0.55 * t) + 0.007 * Math.sin(Math.PI * Math.min(1, t * 1.6));
  return pulledBack(tie, (rand) => [
    ...bundle({
      axis,
      radius,
      count: 70,
      width: 0.018,
      variant: () => 0,
      layer: 0.35,
      depth: [0, 0.65],
      rand,
    }),
    ...bundle({
      axis,
      radius,
      count: 120,
      width: 0.014,
      variant: (r) => (r() < 0.6 ? 1 : 3),
      layer: 1,
      depth: [0.8, 1.05],
      rand,
    }),
  ]);
}

/** Wound into a bun high at the back of the head */
function bun(helmet: HelmetStyle): ScalpHair {
  const tie =
    helmet === 'none' ? scalpPoint(-0.75, 0.7, 0) : scalpPoint(-0.8, -0.72, 0);
  const n = scalpNormal(tie);
  const size = helmet === 'none' ? 0.025 : 0.019;
  const centre = tie.clone().addScaledVector(n, size * 0.55);
  // Locks wound round it, each a turn and more about its own axis
  const wound = (
    rand: () => number,
    count: number,
    depth: number,
    width: number,
    variant: (r: () => number) => number,
    layer: number,
  ): Card[] =>
    Array.from({ length: count }, () => {
      const axis = V(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
      const e1 = V(1, 0, 0).cross(axis);
      if (e1.lengthSq() < 0.01) e1.set(0, 1, 0).cross(axis);
      e1.normalize();
      const e2 = axis.clone().cross(e1);
      const a0 = rand() * Math.PI * 2;
      const turn = Math.PI * (1.3 + 0.5 * rand());
      const r = size * depth * (0.92 + 0.08 * rand());
      const points: THREE.Vector3[] = [];
      const normals: THREE.Vector3[] = [];
      for (let i = 0; i <= 14; i += 1) {
        const a = a0 + (turn * i) / 14;
        const out = e1
          .clone()
          .multiplyScalar(Math.cos(a))
          .addScaledVector(e2, Math.sin(a));
        points.push(centre.clone().addScaledVector(out, r));
        normals.push(out);
      }
      return {
        points,
        normals,
        width: width * (0.8 + 0.4 * rand()),
        variant: variant(rand),
        layer,
        tip: 1,
        fade: 0.002,
      };
    });
  return pulledBack(tie, (rand) => [
    ...wound(rand, 70, 0.8, 0.018, () => 0, 0.35),
    ...wound(rand, 60, 0.92, 0.014, () => 0, 0.6),
    ...wound(rand, 60, 1.02, 0.012, (r) => (r() < 0.6 ? 1 : 2), 1),
  ]);
}

/**
 * Tight curls, faded at the sides and the back: coils standing off the
 * scalp, stacked into a springy heap on top, smaller down into the fade
 */
function curly(): ScalpHair {
  const surface = scalpDistance();
  const up = (root: THREE.Vector3) => smooth01((root.y - 0.14) / 0.05);
  const grown = (root: THREE.Vector3) => smooth01(aboveFade(root) / 0.025);
  const coils = (rand: () => number): Card[] => {
    const cards: Card[] = [];
    const layers = [
      { count: 560, rise: 0.0015, size: 1, reach: 0 },
      { count: 420, rise: 0.0075, size: 1.05, reach: 0.25 },
      { count: 300, rise: 0.0135, size: 1.1, reach: 0.55 },
    ];
    layers.forEach((l, L) => {
      for (const d of spread(Math.round(l.count * 2.6), rand)) {
        const root = onScalp(d);
        const above = aboveFade(root);
        if (above < 0) continue;
        const g = grown(root);
        const u = up(root);
        // The upper layers only where the heap is: on top, not the fade
        if (L > 0 && (u * g < l.reach || rand() > u * g)) continue;
        if (L === 0 && rand() > 0.3 + 0.7 * g) continue;
        // Onto the scalp, then out to the layer's height
        const n = scalpNormal(root);
        const base = root
          .clone()
          .addScaledVector(n, -surface(root.x, root.y, root.z))
          .addScaledVector(n, l.rise * (L === 0 ? 1 : u));
        // Each coil leaning a little its own way
        const axis = n
          .clone()
          .add(V(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.9))
          .normalize();
        const e1 = V(0, 1, 0).cross(axis);
        if (e1.lengthSq() < 0.01) e1.set(1, 0, 0).cross(axis);
        e1.normalize();
        const e2 = axis.clone().cross(e1);
        const scale = l.size * (0.45 + 0.55 * g);
        const radius = 0.0042 * scale * (0.8 + 0.4 * rand());
        const height = 0.011 * scale * (0.8 + 0.4 * rand());
        const turns = 1.2 + 0.5 * rand();
        const a0 = rand() * Math.PI * 2;
        const points: THREE.Vector3[] = [];
        const normals: THREE.Vector3[] = [];
        const steps = 12;
        for (let i = 0; i <= steps; i += 1) {
          const t = i / steps;
          const a = a0 + Math.PI * 2 * turns * t;
          const out = e1
            .clone()
            .multiplyScalar(Math.cos(a))
            .addScaledVector(e2, Math.sin(a));
          points.push(
            base
              .clone()
              .addScaledVector(axis, height * t)
              .addScaledVector(out, radius * (0.7 + 0.3 * t)),
          );
          normals.push(n.clone().lerp(out, 0.45).normalize());
        }
        cards.push({
          points,
          normals,
          width: 0.0055 * scale * (0.8 + 0.4 * rand()),
          variant: L === 0 ? 0 : 3,
          layer: 0.3 + 0.35 * L,
          tip: 0.6,
          fade: 0.001,
        });
      }
    });
    return cards;
  };
  return { above: aboveFade, layers: [], extra: coils };
}

const STYLES: Partial<Record<HairStyle, (helmet: HelmetStyle) => ScalpHair>> = {
  short,
  messy,
  long,
  ponytail,
  bun,
  curly,
};

/** A style's cards, or none for the styles that are only painted */
export function hairCards(style: HairStyle, helmet: HelmetStyle): Card[] {
  const make = STYLES[style];
  return make ? scalpCards(make(helmet), helmet) : [];
}
