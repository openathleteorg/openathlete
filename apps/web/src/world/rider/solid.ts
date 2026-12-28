import * as THREE from 'three';

import type { Primitive, Vec3 } from './sdf';
import { type Section, anticlockwise, resample } from './sweep';

/**
 * A shape swept along a path as a solid: the same tube `sweep` draws (a
 * section, changing along the way, carried along the path without
 * twisting), but as a signed distance field, so tubes can be blended into
 * one another with a fillet (see Sculpture) rather than stuck through each
 * other. The ends are cut square, their edge eased by `round` m.
 *
 * Internally a chain of short prisms, each between two of the path's
 * stations, its section interpolated between theirs; the distance is the
 * nearest prism's. `locate` gives the fraction along the path nearest a
 * point, to paint stripes and bands after meshing.
 */
export interface Solid extends Primitive {
  locate(x: number, y: number, z: number): number;
  /** Its bounding box, tighter than the sphere */
  bounds: { min: Vec3; max: Vec3 };
}

export function solid(
  path: THREE.Vector3[],
  section: (t: number) => Section,
  options: { lateral?: THREE.Vector3; step?: number; round?: number } = {},
): Solid {
  const curve = new THREE.CatmullRomCurve3(path, false, 'centripetal');
  const length = curve.getLength();
  const n = Math.max(2, Math.ceil(length / (options.step ?? 0.016)) + 1);
  const points = Math.max(
    section(0).length,
    section(0.5).length,
    section(1).length,
  );
  const lateral = options.lateral ?? new THREE.Vector3(0, 0, 1);
  const ts: number[] = [];
  const at: THREE.Vector3[] = [];
  const across: THREE.Vector3[] = [];
  const square: THREE.Vector3[] = [];
  const fits: [number, number, number, number][] = [];
  const reach: number[] = [];
  const tangent = new THREE.Vector3();
  for (let i = 0; i < n; i += 1) {
    const t = i / (n - 1);
    ts.push(t);
    at.push(curve.getPointAt(t));
    curve.getTangentAt(t, tangent);
    // Carried along as `sweep` does: the same frame, so the same shape
    const reference = i ? across[i - 1] : lateral;
    const a = reference
      .clone()
      .addScaledVector(tangent, -reference.dot(tangent));
    if (a.lengthSq() < 1e-8)
      a.set(0, 1, 0).addScaledVector(tangent, -tangent.y);
    a.normalize();
    across.push(a);
    square.push(new THREE.Vector3().crossVectors(a, tangent).normalize());
    const shape = resample(anticlockwise(section(t)), points);
    let r = 0;
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, y] of shape) {
      r = Math.max(r, Math.hypot(x, y));
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    reach.push(r);
    // Measured as the ellipse it fits in: a polygon's exact distance cost
    // too much over a whole frame, and the fillets hide the difference
    fits.push([(x1 - x0) / 2, (y1 - y0) / 2, (x0 + x1) / 2, (y0 + y1) / 2]);
  }
  // Each prism's bounding sphere
  const centres: THREE.Vector3[] = [];
  const radii: number[] = [];
  for (let i = 0; i + 1 < n; i += 1) {
    centres.push(at[i].clone().lerp(at[i + 1], 0.5));
    radii.push(
      at[i].distanceTo(at[i + 1]) / 2 + Math.max(reach[i], reach[i + 1]),
    );
  }
  const box = new THREE.Box3().setFromPoints(at);
  const centre = box.getCenter(new THREE.Vector3());
  let radius = 0;
  for (let i = 0; i < n; i += 1)
    radius = Math.max(radius, centre.distanceTo(at[i]) + reach[i]);

  const round = options.round ?? 0.003;
  // At a bend two prisms' ends open a wedge on its outside, closed by an
  // elbow: the section turned about the joint. The way each bend points
  const chords = at.slice(1).map((to, i) => to.clone().sub(at[i]).normalize());
  const bend = at.map((_, i) =>
    i > 0 && i < n - 1
      ? chords[i - 1].clone().sub(chords[i]).normalize()
      : new THREE.Vector3(),
  );

  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const lengths = centres.map((_, i) => at[i].distanceTo(at[i + 1]));
  const scratch: number[] = new Array(n).fill(0);
  // The nearest prism to a point, its distance and the fraction along it
  // One prism's distance, and the fraction along the path it is nearest at
  let where = 0;
  const prism = (i: number, x: number, y: number, z: number) => {
    const a = at[i];
    const b = at[i + 1];
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const abz = b.z - a.z;
    const l = lengths[i];
    const raw = ((x - a.x) * abx + (y - a.y) * aby + (z - a.z) * abz) / (l * l);
    const s = raw < 0 ? 0 : raw > 1 ? 1 : raw;
    e1.copy(across[i])
      .lerp(across[i + 1], s)
      .normalize();
    e2.copy(square[i])
      .lerp(square[i + 1], s)
      .normalize();
    let dx = x - (a.x + abx * s);
    let dy = y - (a.y + aby * s);
    let dz = z - (a.z + abz * s);
    // Past a joint, and by how much
    const joint = raw < 0 && i > 0 ? i : raw > 1 && i < n - 2 ? i + 1 : 0;
    let over = joint ? (raw < 0 ? -raw : raw - 1) * l : 0;
    if (over > 0) {
      const o = bend[joint];
      const out = dx * o.x + dy * o.y + dz * o.z;
      const next = chords[raw < 0 ? i - 1 : i + 1];
      const beyond = dx * next.x + dy * next.y + dz * next.z;
      // In the wedge: past both prisms' ends
      if (out > 0 && (raw < 0 ? beyond > 0 : beyond < 0)) {
        const more = Math.hypot(out, over) - out;
        dx += o.x * more;
        dy += o.y * more;
        dz += o.z * more;
        over = 0;
      }
    }
    const u = dx * e1.x + dy * e1.y + dz * e1.z;
    const v = dx * e2.x + dy * e2.y + dz * e2.z;
    const f0 = fits[i];
    const f1 = fits[i + 1];
    const rx = f0[0] + (f1[0] - f0[0]) * s;
    const ry = f0[1] + (f1[1] - f0[1]) * s;
    const px = u - (f0[2] + (f1[2] - f0[2]) * s);
    const py = v - (f0[3] + (f1[3] - f0[3]) * s);
    const k0 = Math.hypot(px / rx, py / ry);
    const k1 = Math.hypot(px / (rx * rx), py / (ry * ry));
    const flat = k1 < 1e-9 ? -Math.min(rx, ry) : (k0 * (k0 - 1)) / k1;
    where = ts[i] + (ts[i + 1] - ts[i]) * s;
    // How far past the tube's own ends (negative before them)
    const end = Math.max(
      i === 0 ? -raw * l : -Infinity,
      i === n - 2 ? (raw - 1) * l : -Infinity,
    );
    if (end > -round - Math.max(rx, ry)) {
      const ease = Math.min(round, rx * 0.8, ry * 0.8);
      const [a1, b1] = [flat + ease, end + ease];
      const cap =
        Math.min(Math.max(a1, b1), 0) +
        Math.hypot(Math.max(a1, 0), Math.max(b1, 0)) -
        ease;
      if (end > 0 || (raw >= 0 && raw <= 1)) return cap;
    }
    // Inside the bend the next prism takes over; a millimetre shared, so no
    // crack opens between them
    over -= 0.001;
    return over > 0 ? (flat > 0 ? Math.hypot(flat, over) : over) : flat;
  };
  // The nearest prism to a point: the one whose middle is nearest first,
  // then only those whose bounds come closer than it
  const nearest = (x: number, y: number, z: number) => {
    let first = 0;
    let firstD = Infinity;
    const d2: number[] = scratch;
    for (let i = 0; i + 1 < n; i += 1) {
      const c = centres[i];
      const q = (x - c.x) ** 2 + (y - c.y) ** 2 + (z - c.z) ** 2;
      d2[i] = q;
      if (q < firstD) {
        firstD = q;
        first = i;
      }
    }
    let best = prism(first, x, y, z);
    let bestWhere = where;
    for (let i = 0; i + 1 < n; i += 1) {
      if (i === first) continue;
      const reachOut = best + radii[i];
      if (reachOut > 0 && d2[i] > reachOut * reachOut) continue;
      const d = prism(i, x, y, z);
      if (d < best) {
        best = d;
        bestWhere = where;
      }
    }
    return { best, where: bestWhere };
  };
  const lo = new THREE.Vector3(Infinity, Infinity, Infinity);
  const hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  for (let i = 0; i < n; i += 1) {
    lo.min(at[i].clone().subScalar(reach[i]));
    hi.max(at[i].clone().addScalar(reach[i]));
  }
  return {
    bounds: { min: [lo.x, lo.y, lo.z], max: [hi.x, hi.y, hi.z] },
    centre: [centre.x, centre.y, centre.z],
    radius,
    distance: (x, y, z) => {
      // Far from its box, the distance to the box will do: a lower bound,
      // well beyond any fillet, and most of the field is there
      const bx = Math.max(lo.x - x, x - hi.x, 0);
      const by = Math.max(lo.y - y, y - hi.y, 0);
      const bz = Math.max(lo.z - z, z - hi.z, 0);
      const out = Math.hypot(bx, by, bz);
      if (out > 0.02) return out;
      return nearest(x, y, z).best;
    },
    locate: (x, y, z) => nearest(x, y, z).where,
  };
}

/** A disc on an axle along z: radius r, `half` its half-thickness, rounded by `round` */
export function disc(
  c: THREE.Vector3,
  r: number,
  half: number,
  round: number,
): Solid {
  return {
    bounds: {
      min: [c.x - r, c.y - r, c.z - half],
      max: [c.x + r, c.y + r, c.z + half],
    },
    centre: [c.x, c.y, c.z],
    radius: Math.hypot(r, half),
    distance: (x, y, z) => {
      const dx = Math.hypot(x - c.x, y - c.y) - r + round;
      const dy = Math.abs(z - c.z) - half + round;
      return (
        Math.min(Math.max(dx, dy), 0) +
        Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) -
        round
      );
    },
    locate: () => 0,
  };
}
