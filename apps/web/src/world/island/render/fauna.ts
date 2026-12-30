import * as THREE from 'three';

import { rng } from '../../scene/random';
import { withAtmosphere } from './atmosphere';
import type { NatureSet } from './kit';
import {
  type Random,
  fill,
  finish,
  limb,
  lump,
  merge,
  noise3,
  shade,
  srgb,
} from './shapes';
import { islandUniforms } from './shared';

/**
 * The island's life: sheep, goats and cows grazing, spectators at the tops
 * of the cols, gulls over the harbour and the cliffs. Animated in the
 * vertex shader, so a flock costs no more than its draw.
 *
 * Every vertex carries an `anim` attribute: what moves it (nothing, a head
 * grazing, a tail, an arm, a flag, a wing) and the pivot it turns around.
 * Each instance takes its own phase from where it stands, so no two sheep
 * lower their heads together.
 */

/** Detail: 0 for the mid and far distance, 2 up close */
type Detail = 0 | 2;

/** What moves a vertex: x the motion, yzw the pivot */
type Anim = [number, number, number, number];

const MOTION = {
  still: 0,
  graze: 1,
  tail: 2,
  wave: 3,
  clap: 4,
  wing: 5,
  flag: 6,
} as const;

const STILL: Anim = [MOTION.still, 0, 0, 0];

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** A part, ready to merge: coloured (unless already shaded) and animated */
function part(
  geometry: THREE.BufferGeometry,
  colour: THREE.Color | null,
  anim: Anim = STILL,
): THREE.BufferGeometry {
  const g = colour ? fill(geometry, colour) : finish(geometry);
  const count = g.getAttribute('position').count;
  const data = new Float32Array(count * 4);
  for (let i = 0; i < count; i += 1) data.set(anim, i * 4);
  g.setAttribute('anim', new THREE.BufferAttribute(data, 4));
  return g;
}

/**
 * Colours a part face by face from a function of the face's centre: crisp
 * patches (a cow's coat, a jersey's dots), darker towards the ground.
 */
function paintBy(
  geometry: THREE.BufferGeometry,
  colourAt: (x: number, y: number, z: number) => THREE.Color,
  floor: number,
  top: number,
): THREE.BufferGeometry {
  const g = finish(geometry);
  const positions = g.getAttribute('position');
  const colours = new Float32Array(positions.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < positions.count; i += 3) {
    let x = 0;
    let y = 0;
    let z = 0;
    for (let k = 0; k < 3; k += 1) {
      x += positions.getX(i + k) / 3;
      y += positions.getY(i + k) / 3;
      z += positions.getZ(i + k) / 3;
    }
    c.copy(colourAt(x, y, z));
    const up = Math.min(1, Math.max(0, (y - floor) / (top - floor)));
    c.multiplyScalar(0.72 + 0.34 * up);
    for (let k = 0; k < 3; k += 1) colours.set([c.r, c.g, c.b], (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return g;
}

/** A sphere at a place, squashed */
function ball(
  r: number,
  x: number,
  y: number,
  z: number,
  segments = 8,
  scale = v3(1, 1, 1),
  /** A tilt around z, about the ball's own centre */
  tilt = 0,
) {
  return new THREE.SphereGeometry(r, segments, Math.max(4, segments - 2))
    .scale(scale.x, scale.y, scale.z)
    .rotateZ(tilt)
    .translate(x, y, z);
}

/** Cartoon eyes: a white and a pupil, looking forward along +z */
function eyes(
  x: number,
  y: number,
  z: number,
  size: number,
  anim: Anim,
  detail: Detail,
) {
  if (!detail) return [];
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    parts.push(
      part(ball(size, side * x, y, z, 8), srgb(0xfbf8f2), anim),
      part(
        ball(size * 0.55, side * x * 1.02, y, z + size * 0.7, 6),
        srgb(0x1b1a1c),
        anim,
      ),
    );
  }
  return parts;
}

// --- Sculpting --------------------------------------------------------------

/**
 * A cross-section of a lofted body: its centre, its half-width, how far it
 * reaches up and down from the centre, and how square it is (2 an ellipse,
 * more a rounded box).
 */
interface Ring {
  c: THREE.Vector3;
  rx: number;
  up: number;
  down: number;
  square?: number;
}

const ring = (
  x: number,
  y: number,
  z: number,
  rx: number,
  up = rx,
  down = up,
  square = 2,
): Ring => ({ c: v3(x, y, z), rx, up, down, square });

/** More rings between the given ones, on a Catmull-Rom through them all */
function densify(rings: Ring[], steps: number): Ring[] {
  if (steps <= 1) return rings;
  const out: Ring[] = [];
  const at = (i: number) => rings[Math.min(rings.length - 1, Math.max(0, i))];
  const cr = (p0: number, p1: number, p2: number, p3: number, t: number) =>
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  for (let i = 0; i + 1 < rings.length; i += 1)
    for (let s = 0; s < steps; s += 1) {
      const t = s / steps;
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      const f = (k: (r: Ring) => number) => cr(k(a), k(b), k(c), k(d), t);
      out.push({
        c: v3(
          f((r) => r.c.x),
          f((r) => r.c.y),
          f((r) => r.c.z),
        ),
        rx: Math.max(
          0.002,
          f((r) => r.rx),
        ),
        up: Math.max(
          0.002,
          f((r) => r.up),
        ),
        down: Math.max(
          0.002,
          f((r) => r.down),
        ),
        square: f((r) => r.square ?? 2),
      });
    }
  out.push(rings[rings.length - 1]);
  return out;
}

/**
 * A body lofted through its cross-sections, smooth-shaded, closed at both
 * ends with a rounded cap. The section's sides follow world x, its "up"
 * turns with the path: a leg's up is forward, a neck's leans back.
 */
function loft(rings: Ring[], sides: number, steps = 1): THREE.BufferGeometry {
  const all = densify(rings, steps);
  const n = all.length;
  const positions: number[] = [];
  const X = v3(1, 0, 0);
  const tangents = all.map((_, i) =>
    all[Math.min(n - 1, i + 1)].c
      .clone()
      .sub(all[Math.max(0, i - 1)].c)
      .normalize(),
  );
  for (let i = 0; i < n; i += 1) {
    const { c, rx, up, down } = all[i];
    const square = all[i].square ?? 2;
    const t = tangents[i];
    const N = new THREE.Vector3().crossVectors(t, X);
    if (N.lengthSq() < 1e-8) N.set(0, 1, 0);
    N.normalize();
    const S = new THREE.Vector3().crossVectors(N, t).normalize();
    for (let k = 0; k < sides; k += 1) {
      const a = (k / sides) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const e = 2 / square;
      const sx = Math.sign(ca) * Math.abs(ca) ** e;
      const sy = Math.sign(sa) * Math.abs(sa) ** e;
      const p = c
        .clone()
        .addScaledVector(S, rx * sx)
        .addScaledVector(N, (sy > 0 ? up : down) * sy);
      positions.push(p.x, p.y, p.z);
    }
  }
  // Rounded caps: a point a little beyond each end
  const first = all[0];
  const last = all[n - 1];
  const capOut = (r: Ring, t: THREE.Vector3, sign: number) =>
    r.c.clone().addScaledVector(t, sign * Math.min(r.rx, r.up, r.down) * 0.6);
  const start = capOut(first, tangents[0], -1);
  const end = capOut(last, tangents[n - 1], 1);
  positions.push(start.x, start.y, start.z, end.x, end.y, end.z);
  const indices: number[] = [];
  for (let i = 0; i + 1 < n; i += 1)
    for (let k = 0; k < sides; k += 1) {
      const a = i * sides + k;
      const b = i * sides + ((k + 1) % sides);
      const c = a + sides;
      const d = b + sides;
      indices.push(a, c, b, b, c, d);
    }
  const s0 = n * sides;
  const s1 = s0 + 1;
  for (let k = 0; k < sides; k += 1) {
    indices.push(s0, k, (k + 1) % sides);
    indices.push(s1, (n - 1) * sides + ((k + 1) % sides), (n - 1) * sides + k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  // Faces out, whichever way the rings ran
  const p0 = v3(positions[0], positions[1], positions[2]);
  const n0 = v3(0, 0, 0).fromBufferAttribute(g.getAttribute('normal'), 0);
  if (n0.dot(p0.sub(all[0].c)) < 0) {
    for (let i = 0; i < indices.length; i += 3)
      [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
    g.setIndex(indices);
    g.computeVertexNormals();
  }
  return g;
}

/**
 * Fleece: a surface pushed out in round curls, creased between them (the
 * billows of a noise), so the wool is one soft cloud with no seams.
 */
function curly(
  geometry: THREE.BufferGeometry,
  amount: number,
  frequency: number,
  seed: number,
): THREE.BufferGeometry {
  const positions = geometry.getAttribute('position');
  const normals = geometry.getAttribute('normal');
  for (let i = 0; i < positions.count; i += 1) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const z = positions.getZ(i);
    const billow =
      1 - Math.abs(noise3(x * frequency + seed, y * frequency, z * frequency));
    const d = (billow - 0.55) * amount * 2;
    positions.setXYZ(
      i,
      x + normals.getX(i) * d,
      y + normals.getY(i) * d,
      z + normals.getZ(i) * d,
    );
  }
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Paints a part face by face (crisp patches: a coat's markings, a muzzle),
 * a little darker underneath and lighter on the back, as the sky lights it.
 */
function coat(
  geometry: THREE.BufferGeometry,
  colourAt: (x: number, y: number, z: number) => THREE.Color,
  floor: number,
  top: number,
  depth = 0.3,
  /** Colour each corner, not each face: markings with soft edges */
  soft = false,
): THREE.BufferGeometry {
  const g = finish(geometry);
  const positions = g.getAttribute('position');
  const colours = new Float32Array(positions.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < positions.count; i += 3) {
    let x = 0;
    let y = 0;
    let z = 0;
    for (let k = 0; k < 3; k += 1) {
      x += positions.getX(i + k) / 3;
      y += positions.getY(i + k) / 3;
      z += positions.getZ(i + k) / 3;
    }
    for (let k = 0; k < 3; k += 1) {
      const px = soft ? positions.getX(i + k) : x;
      const py = soft ? positions.getY(i + k) : y;
      const pz = soft ? positions.getZ(i + k) : z;
      c.copy(colourAt(px, py, pz));
      const up = Math.min(1, Math.max(0, (py - floor) / (top - floor)));
      c.multiplyScalar(1 - depth + depth * 1.15 * up);
      colours.set([c.r, c.g, c.b], (i + k) * 3);
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return g;
}

/**
 * A leg through its joints, top (inside the body) to fetlock, then the
 * hoof: a little wider at the ground, cloven at the front, dark.
 */
function hoofedLeg(
  joints: THREE.Vector3[],
  radii: number[],
  colourAt: (x: number, y: number, z: number) => THREE.Color,
  hoof: THREE.Color,
  detail: Detail,
) {
  const sides = detail ? 7 : 5;
  // A dome on top, inside the body: no flat end to show at the shoulder
  const crown = joints[0].clone().add(v3(0, radii[0] * 0.9, 0));
  const leg = loft(
    [
      {
        c: crown,
        rx: radii[0] * 0.55,
        up: radii[0] * 0.55,
        down: radii[0] * 0.55,
      },
    ].concat(
      joints.map((c, i) => ({ c, rx: radii[i], up: radii[i], down: radii[i] })),
    ),
    sides,
    detail ? 2 : 1,
  );
  const top = joints[0].y;
  const parts = [part(coat(leg, colourAt, 0, top, 0.25, true), null)];
  const foot = joints[joints.length - 1];
  const r = radii[radii.length - 1];
  const h = Math.max(0.05, r * 1.3);
  // The hoof, pointing a little forward, two claws when seen close
  for (const side of detail ? [-1, 1] : [0]) {
    // The two claws' tops at different heights: no two faces coincide
    const height = side < 0 ? h * 0.92 : h;
    const claw = new THREE.CylinderGeometry(
      r * (detail ? 0.62 : 1.02),
      r * (detail ? 0.72 : 1.15),
      height,
      detail ? 6 : 5,
    )
      .scale(1, 1, 1.18)
      .translate(foot.x + side * r * 0.45, height / 2, foot.z + r * 0.12);
    parts.push(part(claw, hoof));
  }
  return parts;
}

/**
 * Eyes that look alive: an eyeball set into the head, a dark iris, and a
 * spot of light on it. In the head's own frame, looking out along `dir`
 * (mirrored for the other side).
 */
function eyePair(
  at: THREE.Vector3,
  dir: THREE.Vector3,
  size: number,
  iris: THREE.Color,
  detail: Detail,
): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const c = v3(at.x * side, at.y, at.z);
    const d = v3(dir.x * side, dir.y, dir.z).normalize();
    parts.push(
      part(
        ball(size, c.x, c.y, c.z, detail ? 7 : 5),
        detail ? srgb(0xf7f2ea) : iris,
      ),
    );
    if (!detail) continue;
    const pupil = c.clone().addScaledVector(d, size * 0.52);
    parts.push(part(ball(size * 0.62, pupil.x, pupil.y, pupil.z, 6), iris));
    // The catch-light: up and forward on the iris, standing clear of it
    const light = c
      .clone()
      .addScaledVector(d, size * 1.13)
      .add(v3(0, size * 0.28, size * 0.12));
    parts.push(
      part(ball(size * 0.17, light.x, light.y, light.z, 4), srgb(0xffffff)),
    );
  }
  return parts;
}

/**
 * An ear: a leaf, its base at the origin, pointing out to its side (+x for
 * side 1), its hollow facing forward; drooped and swept back by the given
 * angles. Built by rotations only, never mirrored: its faces stay outward.
 */
function ear(
  side: number,
  length: number,
  width: number,
  droop: number,
  sweep: number,
  outside: THREE.Color,
  inside: THREE.Color,
  detail: Detail,
) {
  const leaf = loft(
    [
      ring(0, 0, 0, width * 0.45, width * 0.2),
      ring(0, 0, length * 0.35, width, width * 0.24),
      ring(0, 0, length * 0.8, width * 0.7, width * 0.18),
      ring(0, 0, length, width * 0.15, width * 0.07),
    ],
    detail ? 7 : 5,
    detail ? 2 : 1,
  );
  leaf
    .rotateZ(Math.PI / 2)
    .rotateY((side * Math.PI) / 2)
    // Its hollow a little upward, the way ears are held
    .rotateX(-0.35);
  const coloured = coat(
    leaf,
    (_x, _y, z) => (z > width * 0.06 ? inside : outside),
    -1,
    1,
    0,
  );
  return coloured.rotateZ(-side * droop).rotateY(side * sweep);
}

/** A horn: a tapering tube along a curve, ridged in two tones */
function horn(
  points: THREE.Vector3[],
  base: number,
  colour: THREE.Color,
  tip: THREE.Color,
  detail: Detail,
) {
  const n = points.length;
  const g = loft(
    points.map((c, i) => {
      const r = base * (1 - (i / (n - 1)) * 0.85);
      return { c, rx: r, up: r, down: r };
    }),
    detail ? 7 : 4,
    detail ? 2 : 1,
  );
  // Colour by how far along the horn: pale, darker to the tip, ringed
  const total = points.reduce(
    (sum, p, i) => (i ? sum + p.distanceTo(points[i - 1]) : 0),
    0,
  );
  const start = points[0];
  return coat(
    g,
    (x, y, z) => {
      const along = Math.min(1, v3(x, y, z).distanceTo(start) / total);
      const ridge = Math.sin(along * 40) > 0.6 ? 0.9 : 1;
      return colour
        .clone()
        .lerp(tip, Math.max(0, (along - 0.55) / 0.45))
        .multiplyScalar(ridge);
    },
    -2,
    2,
    0,
  );
}

/** Applies a head's pose to its parts: tilt nose-down, then place */
function pose(
  parts: THREE.BufferGeometry[],
  tilt: number,
  at: THREE.Vector3,
  anim: Anim,
) {
  const m = new THREE.Matrix4()
    .makeTranslation(at.x, at.y, at.z)
    .multiply(new THREE.Matrix4().makeRotationX(tilt));
  return parts.map((p) => part(p.applyMatrix4(m), null, anim));
}

// --- Sheep ------------------------------------------------------------------

/**
 * A sheep: a cloud of fleece over a round barrel, the neck and the legs'
 * tops woolly too, slim legs on small cloven hooves. Sheep_0 is a
 * black-faced Suffolk (bare dark face, long drooping ears), Sheep_1 a
 * merino (pale face under a woolly cap, a pink nose).
 */
function sheep(variant: number, detail: Detail) {
  const random = rng(1100 + variant);
  const merino = variant === 1;
  const wool = merino
    ? [srgb(0xc9bb9c), srgb(0xfffaee)]
    : [srgb(0xbcae92), srgb(0xf7f0df)];
  const skin = merino ? srgb(0xe8d6bf) : srgb(0x2c2623);
  const pivot = v3(0, 0.6, 0.18);
  const head: Anim = [MOTION.graze, pivot.x, pivot.y, pivot.z];
  const parts: THREE.BufferGeometry[] = [];

  // The barrel under the fleece, in the wool's colour: no gap shows
  const bodyRings = [
    ring(0, 0.66, -0.56, 0.08, 0.08),
    ring(0, 0.67, -0.46, 0.2, 0.2, 0.2),
    ring(0, 0.68, -0.25, 0.26, 0.24, 0.24),
    ring(0, 0.68, 0.05, 0.27, 0.25, 0.26),
    ring(0, 0.69, 0.3, 0.24, 0.24, 0.23),
    ring(0, 0.7, 0.44, 0.15, 0.17, 0.15),
    ring(0, 0.71, 0.5, 0.05, 0.06),
  ];
  const fleece: THREE.BufferGeometry[] = [
    curly(
      loft(bodyRings, detail ? 20 : 9, detail ? 3 : 1),
      merino ? 0.04 : 0.05,
      merino ? 15 : 11,
      variant * 7,
    ),
  ];
  // Curls over the back, the flanks and the rump; fewer under the belly
  const curls = detail ? (merino ? 8 : 6) : 3;
  for (let i = 0; i < curls; i += 1) {
    const t = 0.08 + random() * 0.84;
    const k = Math.min(
      bodyRings.length - 2,
      Math.floor(t * (bodyRings.length - 1)),
    );
    const f = t * (bodyRings.length - 1) - k;
    const a = bodyRings[k];
    const b = bodyRings[k + 1];
    const angle = -0.5 + random() * (Math.PI + 1);
    const rx = a.rx + (b.rx - a.rx) * f;
    const ry = a.up + (b.up - a.up) * f;
    const cy = a.c.y + (b.c.y - a.c.y) * f;
    const cz = a.c.z + (b.c.z - a.c.z) * f;
    const r = (merino ? 0.075 : 0.09) + random() * 0.045;
    const curl = lump(r, detail ? 1 : 0, 0.1, random() * 9);
    curl.translate(
      Math.cos(angle) * (rx - r * 0.1),
      cy + Math.sin(angle) * (ry - r * 0.1),
      cz,
    );
    fleece.push(curl);
  }
  // Woolly tops of the legs
  for (const side of [-1, 1])
    for (const z of [0.3, -0.36]) {
      const thigh = lump(0.1, 0, 0.18, random() * 9);
      thigh.scale(0.9, 1.25, 1).translate(side * 0.13, 0.5, z);
      fleece.push(thigh);
    }
  // The tail, a docked woolly stub
  fleece.push(
    lump(0.075, detail ? 1 : 0, 0.2, 4)
      .scale(1, 1.4, 0.9)
      .translate(0, 0.66, -0.6),
  );
  parts.push(
    part(
      shade(merge(fleece), wool[0], wool[1], { random, jitter: 0.02 }),
      null,
    ),
  );

  // Legs: the foreleg straight to its knee, the hind leg back to its hock
  const legColour = (_x: number, y: number) =>
    y > 0.4 ? wool[0] : skin.clone().multiplyScalar(merino ? 0.95 : 1.2);
  for (const side of [-1, 1]) {
    const x = side * 0.13;
    parts.push(
      ...hoofedLeg(
        [
          v3(x, 0.58, 0.28),
          v3(x, 0.38, 0.31),
          v3(x, 0.22, 0.31),
          v3(x, 0.07, 0.33),
        ],
        [0.08, 0.045, 0.034, 0.03],
        legColour,
        srgb(0x221d1a),
        detail,
      ),
      ...hoofedLeg(
        [
          v3(x, 0.6, -0.32),
          v3(x, 0.42, -0.3),
          v3(x, 0.25, -0.41),
          v3(x, 0.07, -0.38),
        ],
        [0.11, 0.07, 0.035, 0.03],
        legColour,
        srgb(0x221d1a),
        detail,
      ),
    );
  }

  // The neck, woolly, reaching forward from inside the shoulders
  const neck = loft(
    [
      ring(0, 0.62, 0.22, 0.13, 0.14),
      ring(0, 0.72, 0.46, 0.13, 0.14, 0.13),
      ring(0, 0.8, 0.6, 0.1, 0.11, 0.1),
    ],
    detail ? 10 : 6,
    detail ? 2 : 1,
  );
  const neckWool = [curly(neck, merino ? 0.03 : 0.04, merino ? 15 : 11, 3)];
  for (let i = 0; i < (detail ? 1 : 0); i += 1) {
    const t = random();
    neckWool.push(
      lump(0.08 + random() * 0.03, detail ? 1 : 0, 0.2, random() * 9).translate(
        (random() - 0.5) * 0.14,
        0.66 + t * 0.14 + 0.05,
        0.32 + t * 0.26,
      ),
    );
  }
  parts.push(
    part(
      shade(merge(neckWool), wool[0], wool[1], { random, jitter: 0.07 }),
      null,
      head,
    ),
  );

  // The head, in its own frame: nose along +z
  const face: THREE.BufferGeometry[] = [];
  const muzzleColour = merino ? srgb(0xd9b3a3) : srgb(0x221d1b);
  const skull = loft(
    [
      ring(0, 0.01, -0.09, 0.05, 0.05),
      ring(0, 0.02, -0.04, 0.085, 0.085, 0.08),
      ring(0, 0.01, 0.04, 0.08, 0.08, 0.075),
      ring(0, -0.01, 0.12, 0.062, 0.062, 0.06),
      ring(0, -0.025, 0.19, 0.05, 0.05, 0.05),
      ring(0, -0.035, 0.23, 0.035, 0.035, 0.035),
    ],
    detail ? 12 : 7,
    detail ? 2 : 1,
  );
  face.push(
    coat(
      skull,
      (_x, y, z) => (z > 0.17 && (merino || y < 0) ? muzzleColour : skin),
      -0.1,
      0.1,
      0.2,
    ),
  );
  // Nostrils, the mouth's line: a few millimetres proud of the muzzle
  if (detail) {
    for (const side of [-1, 1])
      face.push(
        fill(
          ball(
            0.012,
            side * 0.017,
            -0.012,
            0.247,
            6,
            v3(1.2, 0.7, 0.6),
            side * 0.5,
          ),
          srgb(0x150f0e),
        ),
      );
  }
  // The ears: out to the sides, the Suffolk's long and drooping
  for (const side of [-1, 1])
    face.push(
      ear(
        side,
        merino ? 0.1 : 0.13,
        merino ? 0.04 : 0.05,
        merino ? 0.2 : 0.75,
        0.25,
        skin,
        merino ? srgb(0xe7b5a7) : srgb(0x4a3a35),
        detail,
      ).translate(side * 0.065, 0.05, -0.03),
    );
  // A woolly cap on the crown
  const cap: THREE.BufferGeometry[] = [];
  for (let i = 0; i < (merino ? (detail ? 3 : 1) : detail ? 2 : 1); i += 1)
    cap.push(
      lump(0.05 + random() * 0.02, detail ? 1 : 0, 0.2, random() * 9).translate(
        (random() - 0.5) * 0.08,
        0.08 + random() * 0.02,
        -0.05 + random() * (merino ? 0.09 : 0.03),
      ),
    );
  face.push(shade(merge(cap), wool[0], wool[1], { random }));
  face.push(
    ...eyePair(
      v3(0.06, 0.03, 0.045),
      v3(0.8, 0.15, 0.55),
      0.026,
      srgb(0x3a2a1c),
      detail,
    ),
  );
  parts.push(...pose(face, 0.75, v3(0, 0.84, 0.66), head));
  return merge(parts);
}

// --- Goat -------------------------------------------------------------------

/**
 * A chamois-coloured Alpine goat: lean and angular, the spine and hip bones
 * showing, a black stripe down the back, black belly and stockings, a
 * black-striped face, a beard, ears held out, swept-back horns, the tail
 * flicked up.
 */
function goat(detail: Detail) {
  const brown = srgb(0x9a6236);
  const black = srgb(0x231c18);
  const pivot = v3(0, 0.6, 0.18);
  const head: Anim = [MOTION.graze, pivot.x, pivot.y, pivot.z];
  const coatAt = (x: number, y: number) =>
    Math.abs(x) < 0.04 && y > 0.82 ? black : y < 0.5 ? black : brown;
  const parts: THREE.BufferGeometry[] = [];
  const body = loft(
    [
      ring(0, 0.74, -0.52, 0.06, 0.06),
      ring(0, 0.76, -0.45, 0.15, 0.13, 0.15, 2.4),
      ring(0, 0.74, -0.34, 0.17, 0.14, 0.2, 2.4),
      ring(0, 0.71, -0.08, 0.19, 0.15, 0.24, 2.2),
      ring(0, 0.72, 0.16, 0.18, 0.16, 0.23, 2.2),
      ring(0, 0.74, 0.33, 0.14, 0.17, 0.2, 2.3),
      ring(0, 0.76, 0.42, 0.07, 0.1, 0.1),
    ],
    detail ? 16 : 7,
    detail ? 3 : 1,
  );
  parts.push(part(coat(body, coatAt, 0.45, 0.92, 0.3, true), null));
  // Hip bones and withers, showing through the coat
  for (const side of [-1, 1])
    parts.push(
      part(
        coat(
          lump(0.045, detail ? 1 : 0, 0.05, 2 + side)
            .scale(1, 0.7, 1.2)
            .translate(side * 0.09, 0.85, -0.36),
          () => brown,
          0.45,
          0.92,
        ),
        null,
      ),
    );
  // The tail, flicked up, white beneath
  parts.push(
    part(
      loft(
        [
          ring(0, 0.84, -0.48, 0.03, 0.02),
          ring(0, 0.94, -0.53, 0.025, 0.018),
          ring(0, 1.0, -0.52, 0.012, 0.01),
        ],
        detail ? 6 : 4,
        detail ? 2 : 1,
      ),
      black,
      [MOTION.tail, 0, 0.84, -0.48],
    ),
  );
  const stocking = (x: number, y: number) => (y < 0.42 ? black : coatAt(x, y));
  for (const side of [-1, 1]) {
    const x = side * 0.11;
    parts.push(
      ...hoofedLeg(
        [
          v3(x, 0.66, 0.28),
          v3(x, 0.44, 0.31),
          v3(x, 0.26, 0.31),
          v3(x, 0.07, 0.33),
        ],
        [0.075, 0.04, 0.028, 0.024],
        stocking,
        srgb(0x2c2622),
        detail,
      ),
      ...hoofedLeg(
        [
          v3(x, 0.68, -0.32),
          v3(x, 0.48, -0.29),
          v3(x, 0.3, -0.42),
          v3(x, 0.07, -0.39),
        ],
        [0.1, 0.065, 0.03, 0.024],
        stocking,
        srgb(0x2c2622),
        detail,
      ),
    );
  }
  // The neck, long and upright, from inside the shoulders
  const neck = loft(
    [
      ring(0, 0.66, 0.24, 0.1, 0.13, 0.14),
      ring(0, 0.82, 0.4, 0.075, 0.09, 0.1),
      ring(0, 0.96, 0.5, 0.065, 0.08, 0.08),
    ],
    detail ? 10 : 6,
    detail ? 2 : 1,
  );
  parts.push(part(coat(neck, coatAt, 0.45, 1.05, 0.3, true), null, head));

  const face: THREE.BufferGeometry[] = [];
  const skull = loft(
    [
      ring(0, 0.02, -0.08, 0.04, 0.04),
      ring(0, 0.025, -0.04, 0.065, 0.07, 0.065),
      ring(0, 0.015, 0.04, 0.06, 0.06, 0.06),
      ring(0, -0.005, 0.13, 0.045, 0.045, 0.05),
      ring(0, -0.02, 0.2, 0.035, 0.035, 0.04),
      ring(0, -0.03, 0.23, 0.022, 0.022, 0.025),
    ],
    detail ? 12 : 7,
    detail ? 2 : 1,
  );
  // A dark muzzle and a dark blaze down the nose, fading into the brown
  face.push(
    coat(
      skull,
      (x, y, z) => {
        const muzzle = Math.min(1, Math.max(0, (z - 0.14) / 0.06));
        const blaze =
          Math.max(0, 1 - Math.abs(x) / 0.03) *
          Math.min(1, Math.max(0, (y - 0.02) / 0.04)) *
          (z > -0.02 ? 1 : 0);
        return brown.clone().lerp(black, Math.max(muzzle, blaze * 0.85));
      },
      -0.1,
      0.1,
      0.2,
      true,
    ),
  );
  if (detail)
    for (const side of [-1, 1])
      face.push(
        fill(
          ball(
            0.008,
            side * 0.012,
            -0.018,
            0.238,
            6,
            v3(1.3, 0.7, 0.6),
            side * 0.5,
          ),
          srgb(0x0e0b0a),
        ),
      );
  for (const side of [-1, 1]) {
    // Ears held out level
    face.push(
      ear(
        side,
        0.11,
        0.032,
        0.05,
        0.1,
        brown,
        srgb(0xd9a58a),
        detail,
      ).translate(side * 0.05, 0.035, -0.035),
    );
    // Horns sweeping up and back over the neck
    face.push(
      horn(
        [
          v3(side * 0.028, 0.055, -0.03),
          v3(side * 0.038, 0.11, -0.07),
          v3(side * 0.05, 0.13, -0.15),
          v3(side * 0.058, 0.11, -0.22),
        ],
        0.017,
        srgb(0x9c8c76),
        srgb(0x4a4036),
        detail,
      ),
    );
  }
  // The beard, a tuft hanging from the chin
  face.push(
    coat(
      loft(
        [
          ring(0, -0.04, 0.13, 0.018, 0.015),
          ring(0, -0.08, 0.14, 0.016, 0.012),
          ring(0, -0.13, 0.12, 0.006, 0.005),
        ],
        detail ? 6 : 4,
        detail ? 2 : 1,
      ),
      () => black,
      -1,
      1,
      0,
    ),
  );
  face.push(
    ...eyePair(
      v3(0.048, 0.03, 0.03),
      v3(0.85, 0.15, 0.45),
      0.021,
      srgb(0x5a3d12),
      detail,
    ),
  );
  parts.push(...pose(face, 0.65, v3(0, 1.02, 0.58), head));
  return merge(parts);
}

// --- Cow --------------------------------------------------------------------

/**
 * A cow of the mountain pastures, deep in the barrel, the hip bones and the
 * backbone showing, an udder: a Montbéliarde (red pied, white head and
 * legs, a pale pink muzzle, short horns) or a Tarine (fawn, a black muzzle
 * ringed with white, dark-rimmed eyes, lyre horns tipped black). A bell on
 * its collar, a tail that swishes at the flies.
 */
function cow(variant: number, detail: Detail) {
  const tarine = variant === 1;
  const red = srgb(0x9c4526);
  const white = srgb(0xf3ece0);
  const fawn = srgb(0xbf8f5e);
  const dark = srgb(0x2a211d);
  const coatAt = (x: number, y: number, z: number) => {
    if (tarine)
      return fawn
        .clone()
        .lerp(srgb(0x8a6040), Math.min(1, Math.max(0, (z - 0.2) * 0.6)))
        .lerp(srgb(0xe2c49e), y < 0.78 ? 0.45 : 0);
    // Red over the back in large patches, white belly, legs and face
    const n = noise3(x * 1.4 + 2, y * 1.1, z * 1.05 + 1);
    if (y < 0.84 + noise3(z * 2.2, x * 2, 4) * 0.14) return white;
    return n > -0.18 - (y - 0.8) * 0.35 ? red : white;
  };
  const pivot = v3(0, 1.1, 0.68);
  const head: Anim = [MOTION.graze, pivot.x, pivot.y, pivot.z];
  const parts: THREE.BufferGeometry[] = [];
  const body = loft(
    [
      ring(0, 1.15, -1.03, 0.1, 0.1),
      ring(0, 1.15, -0.96, 0.27, 0.22, 0.32, 2.6),
      ring(0, 1.12, -0.7, 0.33, 0.26, 0.4, 2.5),
      ring(0, 1.04, -0.3, 0.38, 0.33, 0.47, 2.3),
      ring(0, 1.02, 0.15, 0.37, 0.35, 0.46, 2.3),
      ring(0, 1.05, 0.55, 0.31, 0.33, 0.42, 2.4),
      ring(0, 1.1, 0.78, 0.22, 0.27, 0.3),
      ring(0, 1.12, 0.88, 0.1, 0.12, 0.12),
    ],
    detail ? 16 : 9,
    detail ? 2 : 1,
  );
  parts.push(part(coat(body, coatAt, 0.55, 1.45, 0.3, true), null));
  // Hip bones and pin bones, and the withers
  const bones: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    bones.push(
      lump(0.09, 0, 0.05, 3 + side)
        .scale(1, 0.5, 1.3)
        .translate(side * 0.21, 1.31, -0.62),
      lump(0.05, 0, 0.05, 5 + side).translate(side * 0.11, 1.24, -0.96),
    );
  }
  bones.push(
    lump(0.14, 0, 0.05, 9).scale(1, 0.6, 1.6).translate(0, 1.33, 0.48),
  );
  // Too small to see in the distance
  if (detail)
    parts.push(part(coat(merge(bones), coatAt, 0.55, 1.45, 0.3, true), null));
  // The udder and its four teats, between the hind legs
  const pink = srgb(0xe8b0a6);
  parts.push(
    part(
      lump(0.16, detail ? 1 : 0, 0.05, 6)
        .scale(1.15, 0.75, 1.1)
        .translate(0, 0.66, -0.5),
      pink,
    ),
  );
  if (detail)
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        parts.push(
          part(
            new THREE.CylinderGeometry(0.018, 0.022, 0.08, 6).translate(
              sx * 0.07,
              0.54,
              -0.5 + sz * 0.07,
            ),
            pink.clone().multiplyScalar(0.92),
          ),
        );
  // The tail: from the root over the pin bones down to the hocks, a tuft
  const tail: Anim = [MOTION.tail, 0, 1.3, -1.02];
  parts.push(
    part(
      coat(
        loft(
          [
            ring(0, 1.3, -1.02, 0.045, 0.045),
            ring(0, 1.15, -1.1, 0.03, 0.03),
            ring(0, 0.85, -1.12, 0.025, 0.025),
            ring(0, 0.62, -1.11, 0.022, 0.022),
          ],
          detail ? 6 : 4,
          detail ? 2 : 1,
        ),
        () => (tarine ? fawn : white),
        0.5,
        1.4,
      ),
      null,
      tail,
    ),
    part(
      lump(0.06, detail ? 1 : 0, 0.3, 8)
        .scale(1, 2, 1)
        .translate(0, 0.52, -1.11),
      tarine ? dark : srgb(0xf8f3ea),
      tail,
    ),
  );
  // Legs: elbow and knee in front, stifle and hock (bending back) behind
  const legAt = (x: number, y: number, z: number) =>
    y > 0.95
      ? coatAt(x, y, z)
      : tarine
        ? fawn.clone().multiplyScalar(0.92)
        : white;
  for (const side of [-1, 1]) {
    const x = side * 0.24;
    parts.push(
      ...hoofedLeg(
        [
          v3(x * 0.85, 0.98, 0.55),
          v3(x, 0.76, 0.58),
          v3(x, 0.44, 0.6),
          v3(x, 0.12, 0.63),
        ],
        [0.14, 0.1, 0.072, 0.062],
        legAt,
        srgb(0x2e2723),
        detail,
      ),
      ...hoofedLeg(
        [
          v3(x * 0.92, 1.02, -0.62),
          v3(x, 0.8, -0.56),
          v3(x, 0.5, -0.82),
          v3(x, 0.12, -0.76),
        ],
        [0.18, 0.13, 0.075, 0.062],
        legAt,
        srgb(0x2e2723),
        detail,
      ),
    );
  }
  // The neck, deep with its dewlap, rising from inside the shoulders
  const neck = loft(
    [
      ring(0, 1.08, 0.62, 0.23, 0.28, 0.36),
      ring(0, 1.1, 0.88, 0.19, 0.22, 0.3),
      ring(0, 1.13, 1.08, 0.16, 0.18, 0.22),
      ring(0, 1.15, 1.22, 0.13, 0.15, 0.17),
    ],
    detail ? 14 : 8,
    detail ? 2 : 1,
  );
  parts.push(part(coat(neck, coatAt, 0.55, 1.45, 0.3, true), null, head));
  // Collar and bell, on the neck: they graze with it. The collar is a band
  // a little proud of the neck all round, the bell hung from its bottom
  const collar = (dz: number, out: number) =>
    ring(0, 1.118, 1.0 + dz, 0.178 + out, 0.196 + out, 0.252 + out);
  parts.push(
    part(
      loft(
        [
          collar(-0.035, 0.012),
          collar(-0.03, 0.03),
          collar(0.03, 0.03),
          collar(0.035, 0.012),
        ],
        detail ? 14 : 8,
      ),
      srgb(0x5a3a26),
      head,
    ),
    part(
      new THREE.CylinderGeometry(0.05, 0.085, 0.14, detail ? 10 : 6).translate(
        0,
        1.118 - 0.252 - 0.03 - 0.06,
        1.0,
      ),
      srgb(0xd8a63a),
      head,
    ),
  );

  // The head, in its own frame: nose along +z
  const face: THREE.BufferGeometry[] = [];
  const muzzle = tarine ? dark : srgb(0xe8c2b2);
  const skull = loft(
    [
      ring(0, 0.03, -0.14, 0.09, 0.08),
      ring(0, 0.04, -0.09, 0.16, 0.13, 0.13, 2.4),
      ring(0, 0.02, 0.05, 0.15, 0.12, 0.13, 2.4),
      ring(0, -0.01, 0.2, 0.11, 0.1, 0.11, 2.4),
      ring(0, -0.02, 0.33, 0.11, 0.1, 0.1, 2.8),
      ring(0, -0.03, 0.4, 0.105, 0.085, 0.09, 2.8),
      ring(0, -0.035, 0.43, 0.07, 0.05, 0.06, 2.4),
    ],
    detail ? 14 : 8,
    detail ? 2 : 1,
  );
  face.push(
    coat(
      skull,
      (x, y, z) => {
        if (z > 0.33) return muzzle;
        // The Tarine's pale ring round its muzzle and its dark-rimmed eyes
        if (tarine && z > 0.27) return srgb(0xf0e2c8);
        if (tarine && Math.hypot(Math.abs(x) - 0.13, y - 0.04, z - 0.0) < 0.06)
          return dark;
        return tarine ? fawn : white;
      },
      -0.15,
      0.15,
      0.18,
    ),
  );
  if (detail)
    for (const side of [-1, 1])
      face.push(
        fill(
          ball(
            0.02,
            side * 0.045,
            -0.01,
            0.438,
            6,
            v3(1.4, 0.8, 0.5),
            side * 0.4,
          ),
          srgb(0x140f0d),
        ),
      );
  for (const side of [-1, 1]) {
    // Ears out level, under the horns
    face.push(
      ear(
        side,
        0.18,
        0.08,
        -0.05,
        0.15,
        tarine ? fawn : white,
        srgb(0xe6b8a8),
        detail,
      ).translate(side * 0.13, 0.03, -0.08),
    );
    // Horns: the Montbéliarde's short and forward, the Tarine's lyre
    const hornPoints = tarine
      ? [
          v3(side * 0.12, 0.1, -0.1),
          v3(side * 0.2, 0.15, -0.08),
          v3(side * 0.24, 0.25, -0.04),
          v3(side * 0.21, 0.34, 0.0),
        ]
      : [
          v3(side * 0.12, 0.1, -0.1),
          v3(side * 0.2, 0.13, -0.07),
          v3(side * 0.24, 0.17, 0.0),
          v3(side * 0.24, 0.22, 0.05),
        ];
    face.push(
      horn(
        hornPoints,
        0.032,
        srgb(0xeee3c8),
        tarine ? srgb(0x1e1a18) : srgb(0x9a8a6c),
        detail,
      ),
    );
  }
  // A curly forelock between the horns
  face.push(
    coat(
      lump(0.07, detail ? 1 : 0, 0.25, 4)
        .scale(1.2, 0.6, 1)
        .translate(0, 0.13, -0.06),
      () => (tarine ? fawn.clone().multiplyScalar(1.08) : white),
      -1,
      1,
      0,
    ),
  );
  face.push(
    ...eyePair(
      v3(0.142, 0.05, 0.02),
      v3(0.85, 0.12, 0.5),
      0.037,
      srgb(0x2a1a10),
      detail,
    ),
  );
  parts.push(...pose(face, 0.85, v3(0, 1.12, 1.32), head));
  return merge(parts);
}

// --- Spectators -------------------------------------------------------------

const SKIN = [0xf1c7a5, 0xd9a47e, 0xa8714f, 0x6e4630].map(srgb);
const HAIR = [0x2b1d14, 0x6b4328, 0xd9b36a, 0x9a9a9a, 0x1a1a1a].map(srgb);
const SHIRTS = [0xe63946, 0x2a9d8f, 0xf4d35e, 0x3a6ea5, 0xf28c28, 0xffffff].map(
  srgb,
);
const TROUSERS = [0x2b3a55, 0x3d3d3d, 0x6b5b45, 0x8a9bb0].map(srgb);

type Pose = 'cheer' | 'flag' | 'clap' | 'wave';

/**
 * A fan at the top of a col: cartoon proportions (a big head), facing the
 * road (+z). Cheering with both arms, waving one, clapping, or swinging a
 * flag on a pole.
 */
function spectator(index: number, detail: Detail) {
  const random = rng(1300 + index);
  const poses: Pose[] = ['cheer', 'flag', 'clap', 'wave', 'flag', 'cheer'];
  const pose = poses[index % poses.length];
  const skin = SKIN[index % SKIN.length];
  const hair = HAIR[Math.floor(random() * HAIR.length)];
  const shirt = SHIRTS[index % SHIRTS.length];
  const trousers = TROUSERS[Math.floor(random() * TROUSERS.length)];
  const shorts = random() < 0.5;
  const segments = detail ? 8 : 5;
  const parts: THREE.BufferGeometry[] = [];
  // Legs and shoes
  for (const side of [-1, 1]) {
    const x = side * 0.1;
    if (shorts)
      parts.push(
        part(limb(v3(x, 0.08, 0), v3(x, 0.5, 0), 0.055, 0.065, segments), skin),
        part(
          limb(v3(x, 0.46, 0), v3(side * 0.09, 0.92, 0), 0.08, 0.09, segments),
          trousers,
        ),
      );
    else
      parts.push(
        part(
          limb(
            v3(x, 0.06, 0),
            v3(side * 0.09, 0.92, 0),
            0.065,
            0.085,
            segments,
          ),
          trousers,
        ),
      );
    parts.push(
      part(
        lump(0.07, 0, 0.05, 2).scale(1, 0.6, 1.7).translate(x, 0.05, 0.05),
        srgb(0x2c2a2e),
      ),
    );
  }
  // The polka-dot jersey of the climbers' prize, on the last cheering fan
  const polka = index === 5;
  const torso = new THREE.CapsuleGeometry(0.18, 0.32, 4, detail ? 12 : 6);
  torso.scale(1, 1, 0.74).translate(0, 1.15, 0);
  parts.push(part(torso, polka ? srgb(0xfbfaf6) : shirt));
  if (polka && detail)
    // Red discs laid on the jersey, in staggered rows
    for (let row = 0; row < 5; row += 1)
      for (let k = 0; k < 7; k += 1) {
        const a = ((k + (row % 2) * 0.5) / 7) * Math.PI * 2;
        const y = 0.93 + row * 0.11;
        const normal = v3(Math.sin(a), 0, Math.cos(a) / 0.74).normalize();
        const disc = new THREE.CylinderGeometry(0.032, 0.032, 0.012, 8);
        disc.applyQuaternion(
          new THREE.Quaternion().setFromUnitVectors(v3(0, 1, 0), normal),
        );
        disc.translate(Math.sin(a) * 0.181, y, Math.cos(a) * 0.181 * 0.74);
        parts.push(part(disc, srgb(0xd8232a)));
      }
  parts.push(
    part(
      new THREE.CylinderGeometry(0.055, 0.06, 0.1, segments).translate(
        0,
        1.5,
        0,
      ),
      skin,
    ),
  );
  // The head: big and round, a nose, eyes, ears, hair or a cap
  parts.push(part(ball(0.155, 0, 1.66, 0, detail ? 16 : 8), skin));
  parts.push(
    part(ball(0.03, 0, 1.64, 0.155, 6), skin.clone().multiplyScalar(0.92)),
  );
  for (const side of [-1, 1])
    parts.push(
      part(ball(0.035, side * 0.152, 1.66, 0, 6, v3(0.6, 1, 1)), skin),
    );
  parts.push(...eyes(0.055, 1.69, 0.13, 0.026, STILL, detail));
  const capped = index === 3 || index === 4;
  if (capped) {
    const cap = new THREE.SphereGeometry(
      0.162,
      detail ? 14 : 8,
      6,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.5,
    );
    cap.translate(0, 1.68, 0);
    parts.push(
      part(cap, SHIRTS[(index + 2) % SHIRTS.length]),
      part(
        new THREE.CylinderGeometry(0.11, 0.11, 0.02, detail ? 12 : 6, 1)
          .scale(1, 1, 1.1)
          .translate(0, 1.69, 0.15),
        SHIRTS[(index + 2) % SHIRTS.length],
      ),
    );
  } else {
    // Hair: a cap of it tilted back, longer at the back for some
    const top = new THREE.SphereGeometry(
      0.165,
      detail ? 14 : 8,
      6,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.52,
    );
    top.rotateX(-0.4).translate(0, 1.67, -0.01);
    parts.push(part(top, hair));
    if (random() < 0.5)
      parts.push(
        part(
          lump(0.12, 0, 0.15, 4).scale(1.2, 1.5, 0.8).translate(0, 1.55, -0.1),
          hair,
        ),
      );
  }
  // Arms: sleeve to the elbow, skin to the hand
  const arm = (
    side: number,
    elbow: THREE.Vector3,
    hand: THREE.Vector3,
    anim: Anim,
  ) => {
    const shoulder = v3(side * 0.21, 1.38, 0);
    parts.push(
      part(limb(shoulder, elbow, 0.06, 0.055, segments), shirt, anim),
      part(limb(elbow, hand, 0.048, 0.042, segments), skin, anim),
      part(ball(0.05, hand.x, hand.y, hand.z, 8), skin, anim),
    );
  };
  for (const side of [-1, 1]) {
    const pivot: Anim = [MOTION.wave, side * 0.21, 1.38, 0];
    if (pose === 'cheer')
      arm(
        side,
        v3(side * 0.34, 1.62, 0.03),
        v3(side * 0.42, 1.92, 0.06),
        pivot,
      );
    else if (pose === 'wave' && side === 1)
      arm(side, v3(side * 0.36, 1.6, 0.04), v3(side * 0.42, 1.9, 0.08), pivot);
    else if (pose === 'clap')
      arm(side, v3(side * 0.27, 1.12, 0.14), v3(side * 0.13, 1.26, 0.36), [
        MOTION.clap,
        side * 0.21,
        1.38,
        0,
      ]);
    else if (pose === 'flag')
      arm(side, v3(side * 0.26, 1.12, 0.16), v3(side * 0.04, 1.2, 0.3), STILL);
    else
      arm(side, v3(side * 0.26, 1.1, 0.02), v3(side * 0.27, 0.84, 0.06), STILL);
  }
  if (pose === 'flag') {
    // The pole swings from the hands; the cloth ripples along it
    const swing: Anim = [MOTION.wave, 0, 1.2, 0.3];
    const cloth: Anim = [MOTION.flag, 0, 1.2, 0.3];
    parts.push(
      part(
        new THREE.CylinderGeometry(0.014, 0.016, 1.7, 5).translate(
          0,
          1.85,
          0.3,
        ),
        srgb(0xc9b18a),
        swing,
      ),
    );
    const flag = new THREE.PlaneGeometry(0.95, 0.62, detail ? 8 : 3, 2);
    flag.translate(0.48, 2.36, 0.3);
    const stripes =
      index === 1
        ? [srgb(0x1f4ea8), srgb(0xffffff), srgb(0xe1342f)]
        : [srgb(0x2a9d4a), srgb(0xffffff), srgb(0xe1342f)];
    parts.push(
      part(
        paintBy(
          flag,
          (x) => stripes[Math.min(2, Math.floor((x / 0.95) * 3))],
          1.6,
          1.8,
        ),
        null,
        cloth,
      ),
    );
  }
  return merge(parts);
}

// --- Gulls ------------------------------------------------------------------

/**
 * A gull: white body and head, a yellow beak, grey wings with black tips,
 * angled at the wrist the way gulls hold them. About 1.3 m across.
 */
function gull(detail: Detail) {
  const white = srgb(0xf7f6f2);
  const grey = srgb(0xaab4bd);
  const tip = srgb(0x26282c);
  // Body and head in one smooth loft: a teardrop, the head round on its
  // short neck; a grey mantle over the back where the wings fold
  const mantle = srgb(0xc4ccd3);
  const body = loft(
    [
      ring(0, 0.01, -0.2, 0.02, 0.012),
      ring(0, 0.01, -0.12, 0.05, 0.045, 0.045),
      ring(0, 0.0, 0.0, 0.075, 0.068, 0.07),
      ring(0, 0.01, 0.12, 0.062, 0.06, 0.06),
      ring(0, 0.035, 0.2, 0.045, 0.045, 0.045),
      ring(0, 0.05, 0.25, 0.055, 0.055, 0.05),
      ring(0, 0.05, 0.31, 0.04, 0.04, 0.035),
    ],
    detail ? 10 : 6,
    detail ? 2 : 1,
  );
  const parts = [
    part(
      coat(
        body,
        (_x, y, z) => (y > 0.04 && z < 0.16 && z > -0.14 ? mantle : white),
        -0.08,
        0.08,
        0.15,
        true,
      ),
      null,
    ),
    // The beak, yellow with the red spot on the lower tip
    part(
      new THREE.ConeGeometry(0.016, 0.08, detail ? 6 : 4)
        .rotateX(Math.PI / 2)
        .translate(0, 0.045, 0.37),
      srgb(0xf2c230),
    ),
  ];
  if (detail) {
    parts.push(part(ball(0.006, 0, 0.037, 0.375, 5), srgb(0xd8402e)));
    for (const side of [-1, 1])
      parts.push(
        part(ball(0.011, side * 0.04, 0.065, 0.3, 6), srgb(0x1b1a1c)),
        part(ball(0.003, side * 0.047, 0.07, 0.307, 4), srgb(0xffffff)),
      );
    // Pink feet tucked under the tail
    for (const side of [-1, 1])
      parts.push(
        part(
          ball(0.014, side * 0.025, -0.055, -0.1, 5, v3(1, 0.5, 1.8)),
          srgb(0xe29a8a),
        ),
      );
  }
  // The tail: a flat wedge
  const tail = new THREE.BufferGeometry();
  tail.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [0, 0.02, -0.18, -0.08, 0.01, -0.36, 0.08, 0.01, -0.36],
      3,
    ),
  );
  parts.push(part(tail, white));
  // Wings: slim, a rounded leading edge, bent back at the wrist, hinged at
  // the shoulder; grey with a white trailing edge and black tips
  for (const side of [-1, 1]) {
    const span: [number, number, number, number][] = [
      // x, y, z of the wing's middle, half the chord
      [0.03, 0.03, -0.01, 0.07],
      [0.22, 0.06, -0.01, 0.08],
      [0.4, 0.065, -0.035, 0.068],
      [0.55, 0.045, -0.08, 0.045],
      [0.68, 0.02, -0.13, 0.012],
    ];
    const wing = loft(
      span.map(([x, y, z, chord]) => ({
        // Built on its own side: the loft turns its faces outward itself
        c: v3(x * side, y, z),
        rx: chord,
        up: 0.012,
        down: 0.006,
      })),
      detail ? 8 : 4,
      detail ? 2 : 1,
    );
    parts.push(
      part(
        coat(
          wing,
          (x, _y, z) => {
            const out = Math.abs(x);
            if (out > 0.5) return tip;
            const trailing = z < -0.06 - out * 0.05;
            return trailing ? srgb(0xf2f3f4) : grey;
          },
          -0.1,
          0.1,
          0.1,
        ),
        null,
        [MOTION.wing, side * 0.04, 0.02, 0],
      ),
    );
  }
  return merge(parts);
}

// --- Material ---------------------------------------------------------------

const MOTION_GLSL = /* glsl */ `
attribute vec4 anim;
#ifdef FAUNA_FLOCK
attribute vec4 flight;
#endif
uniform float uTime;
mat3 faunaRotX(float a) { float c = cos(a); float s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
mat3 faunaRotY(float a) { float c = cos(a); float s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
mat3 faunaRotZ(float a) { float c = cos(a); float s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
float faunaPhase() {
  #ifdef FAUNA_FLOCK
  return fract(flight.w * 0.159);
  #elif defined(USE_INSTANCING)
  vec2 p = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
  #else
  return 0.0;
  #endif
}
// How the moving part turns now, around its pivot
mat3 faunaMotion(float t, float phase) {
  float kind = anim.x;
  float side = sign(anim.y);
  if (kind < 0.5) return mat3(1.0);
  if (kind < 1.5) {
    // Head down to the grass for a while, nibbling, then up to look around
    float c = fract(t / 11.0 + phase);
    float down = smoothstep(0.08, 0.18, c) * (1.0 - smoothstep(0.62, 0.74, c));
    return faunaRotX(down * (1.32 + sin(t * 7.0 + phase * 40.0) * 0.05));
  }
  if (kind < 2.5) {
    float flies = smoothstep(0.2, 0.9, sin(t * 0.37 + phase * 9.0));
    return faunaRotZ(sin(t * 2.3 + phase * 30.0) * 0.45 * (0.2 + flies));
  }
  if (kind < 3.5) return faunaRotZ(sin(t * 5.0 + phase * 20.0 + side * 0.7) * 0.3);
  if (kind < 4.5) return faunaRotY(-side * (0.5 + 0.5 * sin(t * 11.0 + phase * 20.0)) * 0.28);
  if (kind < 5.5) {
    // Flap, then glide with the wings held a little up
    float flapping = smoothstep(-0.2, 0.4, sin(t * 0.45 + phase * 20.0));
    float flap = sin(t * 7.5 + phase * 20.0) * 0.6 * flapping + (1.0 - flapping) * 0.1;
    return faunaRotZ(side * flap);
  }
  return faunaRotZ(sin(t * 3.2 + phase * 20.0) * 0.42);
}
#ifdef FAUNA_FLOCK
// Where a gull of the flock is: circling, rising and falling, banked in
mat3 flockTurn(float t) {
  float a = flight.w + t * flight.z / flight.x;
  return faunaRotY(-a) * faunaRotZ(0.32);
}
vec3 flockPlace(float t) {
  float a = flight.w + t * flight.z / flight.x;
  return vec3(cos(a) * flight.x, flight.y + sin(t * 0.35 + flight.w * 3.0) * 2.5, sin(a) * flight.x);
}
#endif
`;

/** The vertex moved: the part turned around its pivot, the flag rippling */
const MOVE_VERTEX = /* glsl */ `
{
  vec3 local = transformed;
  if (anim.x > 5.5) {
    float d = max(0.0, local.x - anim.y);
    local.z += sin(d * 5.0 - uTime * 9.0 + faunaPhase() * 20.0) * 0.07 * d;
  }
  transformed = faunaR * (local - anim.yzw) + anim.yzw;
  #ifdef FAUNA_FLOCK
  transformed = flockTurn(uTime) * transformed + flockPlace(uTime);
  #endif
}`;

function inject(
  shader: THREE.WebGLProgramParametersWithUniforms,
  normals: boolean,
) {
  shader.uniforms.uTime = islandUniforms.uTime;
  shader.vertexShader = shader.vertexShader.replace(
    '#include <common>',
    `#include <common>\n${MOTION_GLSL}`,
  );
  if (normals)
    shader.vertexShader = shader.vertexShader.replace(
      '#include <beginnormal_vertex>',
      `#include <beginnormal_vertex>
mat3 faunaR = faunaMotion(uTime, faunaPhase());
objectNormal = faunaR * objectNormal;
#ifdef FAUNA_FLOCK
objectNormal = flockTurn(uTime) * objectNormal;
#endif`,
    );
  shader.vertexShader = shader.vertexShader.replace(
    '#include <begin_vertex>',
    `#include <begin_vertex>
${normals ? '' : 'mat3 faunaR = faunaMotion(uTime, faunaPhase());'}
${MOVE_VERTEX}`,
  );
}

/**
 * The animals' and people's material: lit like the rest of the island (a
 * little glow so nothing goes black, a soft rim on the silhouette), moving
 * in the vertex shader. Its shadow-casting twin moves the same way, so a
 * grazing sheep's shadow grazes too: set `customDepthMaterial` to
 * `material.userData.depth` on meshes that cast shadows.
 */
export function faunaMaterial(
  options: { flock?: boolean } = {},
): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.8,
    metalness: 0,
    // Wings and flags are single faces
    side: THREE.DoubleSide,
  });
  const defines = options.flock ? { FAUNA_FLOCK: '' } : {};
  material.defines = defines;
  material.onBeforeCompile = (shader) => {
    withAtmosphere(shader);
    inject(shader, true);
    // Fleece and hair, drawn from the model's own coordinates: fine tufts
    // up close, gone before they would shimmer
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCoat;')
      .replace(
        '#include <begin_vertex>',
        'vCoat = position;\n#include <begin_vertex>',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vCoat;
float coatHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float coatNoise(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec2 e = vec2(0.0, 1.0);
  return mix(
    mix(mix(coatHash(i), coatHash(i + e.yxx), f.x), mix(coatHash(i + e.xyx), coatHash(i + e.yyx), f.x), f.y),
    mix(mix(coatHash(i + e.xxy), coatHash(i + e.yxy), f.x), mix(coatHash(i + e.xyy), coatHash(i + e.yyy), f.x), f.y),
    f.z);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  float near = 1.0 - smoothstep(0.6, 1.5, length(fwidth(vCoat)) * 30.0);
  if (near > 0.0) {
    float tuft = coatNoise(vCoat * vec3(46.0, 24.0, 30.0)) * 0.6 + coatNoise(vCoat * 15.0) * 0.4;
    diffuseColor.rgb *= 1.0 + (tuft - 0.5) * 0.42 * near;
  }
}`,
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
{
  totalEmissiveRadiance += diffuseColor.rgb * 0.1;
  float rim = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 3.0);
  totalEmissiveRadiance += diffuseColor.rgb * rim * 0.4;
}`,
    );
  };
  const depth = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    side: THREE.DoubleSide,
  });
  depth.defines = { ...defines };
  depth.onBeforeCompile = (shader) => inject(shader, false);
  material.userData.depth = depth;
  return material;
}

// --- The set ----------------------------------------------------------------

const BUILDERS: Record<string, (detail: Detail) => THREE.BufferGeometry> = {
  Sheep_0: (d) => sheep(0, d),
  Sheep_1: (d) => sheep(1, d),
  Goat_0: (d) => goat(d),
  Cow_0: (d) => cow(0, d),
  Cow_1: (d) => cow(1, d),
  ...Object.fromEntries(
    Array.from({ length: 6 }, (_, i) => [
      `Spectator_${i}`,
      (d: Detail) => spectator(i, d),
    ]),
  ),
  Seagull: (d) => gull(d),
};

/** The names, by kind, as the island places them */
export const FAUNA = {
  sheep: ['Sheep_0', 'Sheep_1'],
  goat: ['Goat_0'],
  cow: ['Cow_0', 'Cow_1'],
  spectator: Array.from({ length: 6 }, (_, i) => `Spectator_${i}`),
};

/** One model's geometry: detail 2 up close, 0 for the distance */
export function faunaGeometry(name: string, detail: Detail = 2) {
  return BUILDERS[name](detail);
}

/**
 * The animals and spectators as a nature set for the scatter layers: the
 * full model up close, the coarse one beyond (also used far away: at a
 * few hundred metres a sheep is a few pixels).
 */
export function faunaSet(): NatureSet {
  const material = faunaMaterial();
  const set: NatureSet = new Map();
  for (const name of Object.keys(BUILDERS)) {
    if (name === 'Seagull') continue;
    const mid = [{ geometry: faunaGeometry(name, 0), material }];
    set.set(name, {
      name,
      near: [{ geometry: faunaGeometry(name, 2), material }],
      mid,
      far: mid,
    });
  }
  return set;
}

/**
 * A flock of gulls circling over a point, entirely on the GPU: each bird's
 * circle (radius, height, speed, phase) is an instance attribute, and the
 * shader flies it. Nothing to update per frame.
 */
export function gullFlock(
  centre: THREE.Vector3,
  radius: number,
  count: number,
  seed = 1,
): THREE.InstancedMesh {
  const random: Random = rng(1400 + seed);
  const geometry = faunaGeometry('Seagull', 2);
  const flight = new Float32Array(count * 4);
  for (let i = 0; i < count; i += 1)
    flight.set(
      [
        radius * (0.35 + random() * 0.65),
        (random() - 0.4) * 10,
        6 + random() * 3,
        random() * Math.PI * 2,
      ],
      i * 4,
    );
  geometry.setAttribute(
    'flight',
    new THREE.InstancedBufferAttribute(flight, 4),
  );
  geometry.boundingBox = new THREE.Box3(
    new THREE.Vector3(-radius - 1, -6, -radius - 1),
    new THREE.Vector3(radius + 1, 9, radius + 1),
  );
  geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(
    new THREE.Sphere(),
  );
  const mesh = new THREE.InstancedMesh(
    geometry,
    faunaMaterial({ flock: true }),
    count,
  );
  const matrix = new THREE.Matrix4().makeTranslation(
    centre.x,
    centre.y,
    centre.z,
  );
  for (let i = 0; i < count; i += 1) mesh.setMatrixAt(i, matrix);
  // The birds are placed by the shader: bounds that hold their whole flight,
  // so the flock is culled (and framed) like any other mesh
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
  mesh.customDepthMaterial = mesh.material.userData.depth as THREE.Material;
  mesh.name = 'gulls';
  return mesh;
}

/** Every animal and person, by name, as the catalogue shows them */
export const FAUNA_MODELS: Record<
  string,
  { family: string; build: () => THREE.Object3D; far?: () => THREE.Object3D }
> = {
  ...Object.fromEntries(
    Object.keys(BUILDERS).map((name) => [
      name,
      {
        family: 'fauna',
        build: () => {
          const material = faunaMaterial();
          const mesh = new THREE.Mesh(faunaGeometry(name, 2), material);
          mesh.customDepthMaterial = material.userData.depth as THREE.Material;
          return mesh;
        },
        far:
          name === 'Seagull'
            ? undefined
            : () => new THREE.Mesh(faunaGeometry(name, 0), faunaMaterial()),
      },
    ]),
  ),
  GullFlock: {
    family: 'fauna',
    build: () => gullFlock(new THREE.Vector3(0, 6, 0), 6, 8),
  },
};
