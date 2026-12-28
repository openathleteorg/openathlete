import * as THREE from 'three';
import {
  mergeGeometries,
  mergeVertices,
} from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import { meshTagged } from './head';
import {
  type Primitive,
  Sculpture,
  type Step,
  type Vec3,
  basisEuler,
  ellipsoid,
  halfSpace,
  intersect,
} from './sdf';

export const SHOE_REGION = {
  upper: 0,
  accent: 1,
  sole: 2,
  hardware: 3,
  lining: 4,
} as const;

/** A primitive moved by `dy(x)` along y: the toe's spring, a finger's curl */
function lifted(
  p: Primitive,
  dy: (x: number) => number,
  most: number,
): Primitive {
  return {
    centre: p.centre,
    radius: p.radius + most,
    distance: (x, y, z) => p.distance(x, y - dy(x), z),
  };
}

/** A smooth union of a few primitives, as one primitive */
function blend(parts: Primitive[], k: number): Primitive {
  const sculpture = new Sculpture(parts.map((shape) => ({ shape, k, tag: 0 })));
  let radius = 0;
  const centre: Vec3 = [0, 0, 0];
  for (const part of parts)
    for (let i = 0; i < 3; i += 1) centre[i] += part.centre[i] / parts.length;
  for (const part of parts)
    radius = Math.max(
      radius,
      Math.hypot(
        part.centre[0] - centre[0],
        part.centre[1] - centre[1],
        part.centre[2] - centre[2],
      ) + part.radius,
    );
  return { centre, radius, distance: (x, y, z) => sculpture.distance(x, y, z) };
}
/** The hoods' bodies, as the bar a hand round them holds, m */
export const HOOD_RADIUS = 0.019;
/** The bar under its tape, on the tops and the drops, m */
export const BAR_RADIUS = 0.0142;

/** The toe's spring off the ground, m, at x m along the shoe (for s = 1) */
const toeSpring = (x: number) => {
  const t = Math.min(1, Math.max(0, (x - 0.13) / 0.085));
  return 0.014 * t * t;
};

/**
 * The last a road shoe is built round, in the foot bone's frame (x
 * forward along the sole, y up, z out to the left: the outer side), the
 * ankle at the origin, the sole's top at `T` m (for s = 1): a narrow heel,
 * a broad forefoot and a low toe box turning towards the big toe. About
 * 28 cm long for a 1.78 m rider.
 */
function shoeLast(s: number, T: number): Primitive {
  const P = (x: number, y: number, z: number): Vec3 => [x * s, y * s, z * s];
  return blend(
    [
      ellipsoid(P(-0.031, T + 0.044, 0.002), P(0.039, 0.049, 0.031)),
      ellipsoid(P(0.045, T + 0.041, -0.002), P(0.075, 0.044, 0.036)),
      ellipsoid(P(0.122, T + 0.023, -0.006), P(0.064, 0.028, 0.042)),
      ellipsoid(
        P(0.176, T + 0.0165, -0.011),
        P(0.045, 0.0195, 0.034),
        basisEuler(0, 0.22, 0),
      ),
    ],
    0.03 * s,
  );
}

/** The collar's height over the sole's top, m: the shoe's own, whoever wears it */
export const SHOE_COLLAR = 0.0853;

/**
 * The collar: a padded cuff closing the upper on the sock, along the edge
 * measured on both: how far from the ankle and how high, m, every 30 degrees
 * from the instep, round the outer side to the heel and back by the inner
 */
function cuffLine(s: number, spindle: [number, number]) {
  const T = shoeSoleTop(spindle, s) / s;
  // The further back the ankle, the further ahead of it the instep
  const instep = Math.max(0, spindle[0] / s - 0.1169) * 1.25;
  const edge: [number, number][] = [
    [0.058, 0.0075],
    [0.0595, 0.0045],
    [0.0425, -0.0045],
    [0.0305, -0.0105],
    [0.0325, -0.0085],
    [0.041, -0.003],
    [0.046, -0.001],
    [0.039, -0.003],
    [0.031, -0.0085],
    [0.0275, -0.0105],
    [0.034, -0.0045],
    [0.0435, 0.003],
  ];
  return new THREE.CatmullRomCurve3(
    edge.map(([r, y], i) => {
      const a = (i / edge.length) * Math.PI * 2;
      return new THREE.Vector3(
        -0.007 + r * Math.cos(a) + instep * Math.max(0, Math.cos(a)),
        T + SHOE_COLLAR + y,
        r * Math.sin(a),
      ).multiplyScalar(s);
    }),
    true,
  );
}

function cuff(s: number, spindle: [number, number]): Primitive {
  const line = cuffLine(s, spindle).getPoints(36);
  const thick = 0.0048 * s;
  return {
    centre: [0, 0, 0],
    radius: 0.07 * s,
    distance: (x, y, z) => {
      let nearest = Infinity;
      for (let i = 0; i + 1 < line.length; i += 1) {
        const a = line[i];
        const dx = line[i + 1].x - a.x;
        const dy = line[i + 1].y - a.y;
        const dz = line[i + 1].z - a.z;
        const t = Math.min(
          1,
          Math.max(
            0,
            ((x - a.x) * dx + (y - a.y) * dy + (z - a.z) * dz) /
              (dx * dx + dy * dy + dz * dz),
          ),
        );
        nearest = Math.min(
          nearest,
          Math.hypot(x - a.x - dx * t, y - a.y - dy * t, z - a.z - dz * t),
        );
      }
      return nearest - thick;
    },
  };
}

/**
 * The left shoe's upper: the last above the sole, cut at the collar (high
 * at the heel, lower over the instep), a low padded tongue, the opening
 * round the ankle lined. Smooth on purpose: the straps, panels and seams
 * are painted (`shoeMaterial`), the dials and wires are their own meshes,
 * so nothing finer than the field's cells has to be sculpted.
 */
export function sculptShoe(s: number, spindle: [number, number]): Sculpture {
  const steps: Step[] = [];
  const P = (x: number, y: number, z: number): Vec3 => [x * s, y * s, z * s];
  const T = shoeSoleTop(spindle, s) / s;
  const spring = (x: number) => toeSpring(x / s) * s;
  const add = (shape: Primitive, k: number, tag: number = SHOE_REGION.upper) =>
    steps.push({ shape: lifted(shape, spring, 0.015 * s), k: k * s, tag });
  const carve = (shape: Primitive, k: number, tag: number) =>
    steps.push({
      shape: lifted(shape, spring, 0.015 * s),
      k: k * s,
      tag,
      carve: true,
    });
  add(
    intersect(
      [
        shoeLast(s, T),
        // Its bottom inside the sole, which wraps up over it
        halfSpace(P(0, T - 0.002, 0), [0, -1, 0]),
        halfSpace(P(0, T + 0.08, 0), [0.14, 1, 0]),
      ],
      0.006 * s,
    ),
    0,
  );
  // The tongue, filling the instep up to the ankle's front, flush
  add(
    ellipsoid(
      P(0.043, T + 0.071, -0.002),
      P(0.04, 0.012, 0.023),
      basisEuler(0, 0, -0.55),
    ),
    0.014,
  );
  // The opening round the ankle, its collar padded and lined
  carve(
    ellipsoid(P(-0.014, T + 0.102, 0.0), P(0.042, 0.032, 0.029)),
    0.008,
    SHOE_REGION.lining,
  );
  steps.push({ shape: cuff(s, spindle), k: 0.006 * s, tag: SHOE_REGION.upper });
  return new Sculpture(steps);
}

/** A region one-hot, as the shoe's shader reads it: accent, sole, hardware, lining */
const SOLE_TAG: [number, number, number, number] = [0, 1, 0, 0];
const HARDWARE_TAG: [number, number, number, number] = [0, 0, 1, 0];
const ACCENT_TAG: [number, number, number, number] = [1, 0, 0, 0];
/** Accent and hardware at once: bare metal (the cleat's bolts) */
const METAL_TAG: [number, number, number, number] = [1, 0, 1, 0];

/** A geometry keeping only position and normal, tagged with one region */
function tagged(
  g: THREE.BufferGeometry,
  tag: [number, number, number, number],
) {
  const out = (g.index ? g : g.toNonIndexed()).clone();
  for (const name of Object.keys(out.attributes))
    if (name !== 'position' && name !== 'normal') out.deleteAttribute(name);
  if (!out.index) {
    const n = out.getAttribute('position').count;
    out.setIndex(Array.from({ length: n }, (_, i) => i));
  }
  const n = out.getAttribute('position').count;
  const region = new Float32Array(n * 4);
  for (let v = 0; v < n; v += 1) region.set(tag, v * 4);
  out.setAttribute('region', new THREE.BufferAttribute(region, 4));
  return out;
}

/**
 * The last's outline seen from above at one height, as a closed loop of
 * `count` points evenly spaced along it, counter-clockwise in (x, z)
 */
function lastOutline(last: Primitive, y: number, s: number, count: number) {
  const cx = 0.075 * s;
  const cz = -0.004 * s;
  const raw: [number, number][] = [];
  const steps = 360;
  for (let i = 0; i < steps; i += 1) {
    const a = (i / steps) * Math.PI * 2;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    let lo = 0;
    let hi = 0.25 * s;
    for (let k = 0; k < 32; k += 1) {
      const mid = (lo + hi) / 2;
      if (last.distance(cx + dx * mid, y, cz + dz * mid) < 0) lo = mid;
      else hi = mid;
    }
    raw.push([cx + dx * lo, cz + dz * lo]);
  }
  // Even spacing along the loop: the toe and heel as finely as the sides
  const lengths = [0];
  for (let i = 1; i <= steps; i += 1) {
    const a = raw[i - 1];
    const b = raw[i % steps];
    lengths.push(lengths[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = lengths[steps];
  const out: [number, number][] = [];
  let j = 0;
  for (let i = 0; i < count; i += 1) {
    const at = (i / count) * total;
    while (lengths[j + 1] < at) j += 1;
    const t = (at - lengths[j]) / (lengths[j + 1] - lengths[j]);
    const a = raw[j];
    const b = raw[(j + 1) % steps];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

/**
 * The sole: a thin plate following the last's outline a few millimetres
 * proud of the upper, its rim rounded, wrapping a little up over the
 * upper's foot so the seam is a clean line; deeper under the heel, its
 * toe sprung up with the upper's. Built as rings round the outline, not
 * from the field, so its edges are exact.
 */
function soleGeometry(s: number, T: number) {
  const last = shoeLast(s, T);
  const N = 112;
  const outline = lastOutline(last, (T + 0.007) * s, s, N);
  const normals = outline.map((_, i) => {
    const a = outline[(i + N - 1) % N];
    const b = outline[(i + 1) % N];
    const tx = b[0] - a[0];
    const tz = b[1] - a[1];
    const l = Math.hypot(tx, tz) || 1;
    return [tz / l, -tx / l] as [number, number];
  });
  // Under the heel the sole is deeper: a stack of a few millimetres
  const bottom = (x: number) => {
    const ease = (t: number) => t * t * (3 - 2 * t);
    const t = Math.min(1, Math.max(0, (-0.012 - x) / 0.012));
    // Hollowed under the arch, between the cleat and the heel
    const arch = Math.max(0, 1 - Math.abs(x - 0.018) / 0.04);
    return T - 0.0085 - 0.006 * ease(t) + 0.004 * ease(arch);
  };
  // The rim's section, top to bottom: out from the outline (m) and height,
  // `false` measured from the sole's top, `true` from its bottom
  const section: [number, number, boolean][] = [
    [-0.006, T + 0.0035, false],
    [-0.001, T + 0.0047, false],
    [0.0009, T + 0.0042, false],
    [0.0016, T + 0.0028, false],
    [0.0014, T + 0.0008, false],
    [-0.0012, 0.0042, true],
    [-0.0045, 0.0014, true],
    [-0.0068, 0.0003, true],
    [-0.0095, 0, true],
  ];
  const positions: number[] = [];
  const index: number[] = [];
  for (const [o, y, fromBottom] of section)
    for (let i = 0; i < N; i += 1) {
      const x = outline[i][0] + normals[i][0] * o * s;
      const z = outline[i][1] + normals[i][1] * o * s;
      const h = fromBottom ? bottom(x / s) + y : y;
      positions.push(x, h * s, z);
    }
  for (let j = 0; j + 1 < section.length; j += 1)
    for (let i = 0; i < N; i += 1) {
      const a = j * N + i;
      const b = j * N + ((i + 1) % N);
      const c = a + N;
      const d = b + N;
      index.push(a, c, b, b, c, d);
    }
  // The underside: rings drawn in towards the middle, following the
  // heel's step down, so it is not one slanted fan
  const rim = (section.length - 1) * N;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < N; i += 1) {
    cx += positions[(rim + i) * 3] / N;
    cz += positions[(rim + i) * 3 + 2] / N;
  }
  const under = positions.length / 3;
  const rings = [1, 0.7, 0.4];
  for (const k of rings)
    for (let i = 0; i < N; i += 1) {
      const x = cx + (positions[(rim + i) * 3] - cx) * k;
      const z = cz + (positions[(rim + i) * 3 + 2] - cz) * k;
      positions.push(x, bottom(x / s) * s, z);
    }
  const centre = positions.length / 3;
  positions.push(cx, bottom(cx / s) * s, cz);
  for (let j = 0; j + 1 < rings.length; j += 1)
    for (let i = 0; i < N; i += 1) {
      const a = under + j * N + i;
      const b = under + j * N + ((i + 1) % N);
      index.push(a, a + N, b, b, a + N, b + N);
    }
  const last5 = under + (rings.length - 1) * N;
  for (let i = 0; i < N; i += 1)
    index.push(last5 + i, centre, last5 + ((i + 1) % N));
  for (let v = 0; v < positions.length; v += 3)
    positions[v + 1] += toeSpring(positions[v] / s) * s;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  orientOutward(g, new THREE.Vector3(0.075 * s, T * s, -0.004 * s));
  g.computeVertexNormals();
  return g;
}

/**
 * Turns a closed, consistently wound geometry's faces outward, if they
 * were wound inward: judged by its faces' summed normals dotted with the
 * way out from a point inside it
 */
function orientOutward(g: THREE.BufferGeometry, inside: THREE.Vector3) {
  const p = g.getAttribute('position');
  const index = g.getIndex()!;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  let sum = 0;
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(p, index.getX(i));
    b.fromBufferAttribute(p, index.getX(i + 1));
    c.fromBufferAttribute(p, index.getX(i + 2));
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    sum += n.dot(a.add(b).add(c).divideScalar(3).sub(inside));
  }
  if (sum >= 0) return;
  const array = index.array;
  for (let i = 0; i < array.length; i += 3) {
    const t = array[i + 1];
    array[i + 1] = array[i + 2];
    array[i + 2] = t;
  }
}

/**
 * A solid of revolution round +y from a profile of (radius, height)
 * points, its radius varied round it by `around(angle)`: a dial's knurl
 */
function revolve(
  profile: [number, number][],
  segments: number,
  around: (angle: number) => number = () => 1,
) {
  const positions: number[] = [];
  const index: number[] = [];
  for (const [r, y] of profile)
    for (let i = 0; i < segments; i += 1) {
      const a = (i / segments) * Math.PI * 2;
      const k = r > 0 ? around(a) : 1;
      positions.push(Math.cos(a) * r * k, y, Math.sin(a) * r * k);
    }
  for (let j = 0; j + 1 < profile.length; j += 1)
    for (let i = 0; i < segments; i += 1) {
      const a = j * segments + i;
      const b = j * segments + ((i + 1) % segments);
      index.push(a, b, a + segments, b, b + segments, a + segments);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  orientOutward(g, new THREE.Vector3(0, profile[0][1], 0));
  g.computeVertexNormals();
  return g;
}

/** A point of a field's surface near `p`, `lift` m off it, and its normal */
function onField(field: Sculpture, p: THREE.Vector3, lift = 0) {
  const e = 0.0002;
  const n = new THREE.Vector3();
  for (let i = 0; i < 8; i += 1) {
    const d = field.distance(p.x, p.y, p.z) - lift;
    n.set(
      field.distance(p.x + e, p.y, p.z) - field.distance(p.x - e, p.y, p.z),
      field.distance(p.x, p.y + e, p.z) - field.distance(p.x, p.y - e, p.z),
      field.distance(p.x, p.y, p.z + e) - field.distance(p.x, p.y, p.z - e),
    ).normalize();
    p.addScaledVector(n, -d);
  }
  return { at: p, normal: n };
}

/**
 * A BOA-style dial: a low knurled drum on a base, its cap in the accent
 * colour, standing on the upper along its normal
 */
function dialGeometry(s: number, at: THREE.Vector3, normal: THREE.Vector3) {
  const r = 0.0118 * s;
  const knurl = (a: number) => 1 + 0.045 * Math.pow(Math.cos(a * 8), 2);
  const body = revolve(
    [
      [r * 1.04, -0.002 * s],
      [r * 1.08, 0.0012 * s],
      [r * 1.02, 0.0022 * s],
      [r, 0.0028 * s],
      [r, 0.0062 * s],
      [r * 0.94, 0.0072 * s],
      [r * 0.72, 0.0077 * s],
      [r * 0.7, 0.0074 * s],
    ],
    96,
    (a) => (a >= 0 ? knurl(a) : 1),
  );
  // The knurl only on the drum: the base and the cap's rim round
  const p = body.getAttribute('position');
  for (let v = 0; v < p.count; v += 1) {
    const y = p.getY(v);
    if (y < 0.0025 * s || y > 0.0065 * s) {
      const x = p.getX(v);
      const z = p.getZ(v);
      const a = Math.atan2(z, x);
      const k = 1 / knurl(a);
      p.setXYZ(v, x * k, y, z * k);
    }
  }
  body.computeVertexNormals();
  const cap = revolve(
    [
      [r * 0.7, 0.0074 * s],
      [r * 0.66, 0.0079 * s],
      [r * 0.45, 0.0083 * s],
      [0, 0.0084 * s],
    ],
    32,
  );
  const q = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    normal,
  );
  const parts = [tagged(body, HARDWARE_TAG), tagged(cap, ACCENT_TAG)];
  for (const g of parts) {
    // Low on the upper
    g.scale(1, 0.72, 1);
    g.applyQuaternion(q);
    g.translate(at.x, at.y, at.z);
  }
  return parts;
}

/**
 * The left shoe, whole: the upper from the field, the sole, the dials and
 * their wires, the heel pad and the cleat with its bolts
 */
export function meshShoe(s: number, spindle: [number, number]) {
  const T = shoeSoleTop(spindle, s) / s;
  const [fx] = spindle;
  const field = sculptShoe(s, spindle);
  const upper = meshTagged(
    field,
    [-0.09 * s, (T - 0.01) * s, -0.07 * s],
    [0.24 * s, 0.05 * s, 0.065 * s],
    0.0041 * s,
    2,
  );
  const parts: THREE.BufferGeometry[] = [upper];
  parts.push(tagged(soleGeometry(s, T), SOLE_TAG));
  // The lining, drawn across the collar round the ankle: without it the
  // upper's inside shows as white shards beside the sock
  const rim = cuffLine(s, spindle).getPoints(36).slice(0, -1);
  const lining = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-0.007 * s, (T + SHOE_COLLAR) * s, 0),
    ...rim,
  ]);
  lining.setIndex(
    rim.flatMap((_, i) => [0, 1 + ((i + 1) % rim.length), 1 + i]),
  );
  lining.computeVertexNormals();
  parts.push(tagged(lining, HARDWARE_TAG));

  const V = (x: number, y: number, z: number) =>
    new THREE.Vector3(x * s, y * s, z * s);
  // The cuff's binding, a dark piping along its crest
  const binding = new THREE.TubeGeometry(
    cuffLine(s, spindle),
    64,
    0.0026 * s,
    8,
    true,
  ).translate(0, 0.0032 * s, 0);
  parts.push(tagged(binding, HARDWARE_TAG));

  // Two dials on the outer side of the instep, each pulling a wire
  // across the tongue to two guides on its inner edge and back
  const dials = [
    { seed: V(0.066, T + 0.064, 0.029), x: 0.07, reach: 0.011, low: 0.066 },
    { seed: V(0.112, T + 0.048, 0.032), x: 0.11, reach: 0.013, low: 0.05 },
  ];
  for (const d of dials) {
    const { at, normal } = onField(field, d.seed.clone(), 0.0008 * s);
    parts.push(...dialGeometry(s, at, normal));
    const guides = [-1, 1].map(
      (side) =>
        onField(field, V(d.x + side * d.reach, T + d.low, -0.026), 0.0009 * s)
          .at,
    );
    // Dial to the first guide, along the inner side to the second, back
    const loop = [at, guides[0], guides[1], at];
    for (let k = 0; k + 1 < loop.length; k += 1) {
      const points: THREE.Vector3[] = [];
      for (let i = 0; i <= 14; i += 1) {
        const p = loop[k].clone().lerp(loop[k + 1], i / 14);
        points.push(onField(field, p, 0.0016 * s).at);
      }
      const wire = new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(points),
        18,
        0.0007 * s,
        4,
      );
      parts.push(tagged(wire, HARDWARE_TAG));
    }
    // The guides: small moulded tabs the wire turns through
    for (const g of guides) {
      const { normal } = onField(field, g.clone(), 0);
      const tab = new THREE.CapsuleGeometry(0.0034 * s, 0.009 * s, 3, 10);
      tab.rotateZ(Math.PI / 2);
      tab.scale(1, 1, 0.55);
      tab.applyQuaternion(
        new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0, 0, 1),
          normal,
        ),
      );
      tab.translate(g.x, g.y, g.z);
      parts.push(tagged(tab, HARDWARE_TAG));
    }
  }

  // The heel pad, replaceable rubber under the deeper heel
  const pad = new THREE.CylinderGeometry(0.0122 * s, 0.0112 * s, 0.003 * s, 28);
  pad.scale(1.3, 1, 1);
  pad.translate(-0.037 * s, (T - 0.0145 - 0.0008) * s, 0.001 * s);
  parts.push(tagged(mergeVertices(pad), HARDWARE_TAG));

  // The cleat: a three-bolt triangle, its point forward, on the ball
  const cleat = new THREE.Shape();
  const corners: [number, number][] = [
    [0.04, 0],
    [-0.028, 0.036],
    [-0.028, -0.036],
  ];
  const round = 0.4;
  for (let i = 0; i < 3; i += 1) {
    const a = corners[(i + 2) % 3];
    const b = corners[i];
    const c = corners[(i + 1) % 3];
    const from: [number, number] = [
      b[0] + (a[0] - b[0]) * round * 0.5,
      b[1] + (a[1] - b[1]) * round * 0.5,
    ];
    const to: [number, number] = [
      b[0] + (c[0] - b[0]) * round * 0.5,
      b[1] + (c[1] - b[1]) * round * 0.5,
    ];
    if (i === 0) cleat.moveTo(from[0] * s, from[1] * s);
    else cleat.lineTo(from[0] * s, from[1] * s);
    cleat.quadraticCurveTo(b[0] * s, b[1] * s, to[0] * s, to[1] * s);
  }
  cleat.closePath();
  const depth = 0.0095 * s;
  const bevel = 0.0016 * s;
  const cleatGeometry = new THREE.ExtrudeGeometry(cleat, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 6,
  });
  cleatGeometry.rotateX(Math.PI / 2);
  cleatGeometry.translate(fx, (T - 0.0085 - 0.0005) * s - bevel, 0);
  parts.push(tagged(mergeVertices(cleatGeometry), HARDWARE_TAG));
  // Its three bolts, set into it
  for (const [bx, bz] of [
    [0.018, 0],
    [-0.012, 0.0215],
    [-0.012, -0.0215],
  ]) {
    const bolt = new THREE.CylinderGeometry(
      // Fine enough for the glove's cuff to end on a clean edge
      0.0027 * s,
      0.0038 * s,
      0.0016 * s,
      14,
    );
    bolt.translate(
      fx + bx * s,
      (T - 0.0085) * s - depth - 2 * bevel + 0.0006 * s,
      bz * s,
    );
    parts.push(tagged(mergeVertices(bolt), METAL_TAG));
  }

  const geometry = mergeGeometries(parts)!;
  // Which side is out: +1 here, turned by `mirrorZ` for the right shoe,
  // so the shader paints the outer side's panels on both
  const side = new Float32Array(geometry.getAttribute('position').count).fill(
    1,
  );
  geometry.setAttribute('side', new THREE.BufferAttribute(side, 1));
  return geometry;
}

/** Height of the sole's top over the ankle, m: the cleat clears the spindle */
export const shoeSoleTop = (spindle: [number, number], s: number) =>
  spindle[1] + 0.03 * s;

/** Mirrors a left-side geometry into the right's: z flipped, faces turned back */
export function mirrorZ(geometry: THREE.BufferGeometry) {
  const g = geometry.clone();
  g.scale(1, 1, -1);
  // A geometry that knows its outer side (the shoes) has it turned too
  const side = g.getAttribute('side');
  if (side) for (let v = 0; v < side.count; v += 1) side.setX(v, -side.getX(v));
  const index = g.getIndex()!;
  const array = index.array;
  for (let i = 0; i < array.length; i += 3) {
    const t = array[i + 1];
    array[i + 1] = array[i + 2];
    array[i + 2] = t;
  }
  index.needsUpdate = true;
  return g;
}
