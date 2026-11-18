import { eyes, scaled } from './head';
import {
  type Primitive,
  Sculpture,
  type Step,
  type Vec3,
  basisAlong,
  basisEuler,
  capsule,
  ellipsoid,
  halfSpace,
  intersect,
  roundBox,
  roundCone,
  shell,
  sphere,
  torus,
} from './sdf';
import type { GlassesStyle, HelmetStyle } from './spec';

/**
 * What a rider wears on the head: the helmets (road, aero, classic cap)
 * and the glasses, in the head bone's frame (x forward, y up, z the left
 * ear, origin the top of the neck), for a 0.265 m head scaled by `k`.
 */

/** The road helmet's outer shape: long, low, swept back */
const ROAD = {
  c: [-0.022, 0.116, 0] as Vec3,
  r: [0.158, 0.118, 0.112] as Vec3,
};

/** The volume a helmet takes: hair stops at it */
export function helmetVolume(style: HelmetStyle, k: number): Primitive | null {
  if (style === 'none') return null;
  // What hair cannot be: above the rim and outside the shell's inner face.
  // Under the shell it stays (and shows through the vents); below the rim
  // it falls free
  const solid = helmetSolid(style, k);
  const inset = (style === 'classic' ? 0.004 : 0.012) * k;
  const rim =
    style === 'classic'
      ? halfSpace([0, 0.08 * k, 0], [0.25, -1, 0])
      : halfSpace([0, 0.088 * k, 0], [0.28, -1, 0]);
  return {
    centre: solid.centre,
    radius: solid.radius + 0.06 * k,
    distance: (x, y, z) =>
      Math.max(rim.distance(x, y, z), -(solid.distance(x, y, z) + inset)),
  };
}

/** The helmet's outside, solid: what hair must stay under */
function helmetSolid(style: HelmetStyle, k: number): Primitive {
  const P = (x: number, y: number, z: number): Vec3 => [x * k, y * k, z * k];
  if (style === 'aero')
    return ellipsoid(
      P(-0.04, 0.12, 0),
      scaled([0.17, 0.114, 0.112], k),
      basisEuler(0, 0, 0.1),
    );
  if (style === 'classic')
    return ellipsoid(P(-0.004, 0.116, 0), scaled([0.118, 0.108, 0.098], k));
  return ellipsoid(scaled(ROAD.c, k), scaled(ROAD.r, k));
}

/** A point on the road helmet's surface over (x, z), pulled in by `inset` */
function onRoad(x: number, z: number, inset: number): Vec3 {
  const [cx, cy] = ROAD.c;
  const [rx, ry, rz] = ROAD.r;
  const u = (x - cx) / rx;
  const w = z / rz;
  const y = cy + (ry - inset) * Math.sqrt(Math.max(0, 1 - u * u - w * w));
  return [x, y, z];
}

/** Regions of a helmet's surface */
export const HELMET_REGION = {
  shell: 0,
  accent: 1,
  foam: 2,
  strap: 3,
} as const;

export function sculptHelmet(style: HelmetStyle, k: number): Sculpture | null {
  if (style === 'none') return null;
  const steps: Step[] = [];
  const P = (x: number, y: number, z: number): Vec3 => [x * k, y * k, z * k];
  const add = (
    shape: Primitive,
    k0: number,
    tag: number = HELMET_REGION.shell,
  ) => steps.push({ shape, k: k0 * k, tag });
  const carve = (
    shape: Primitive,
    k0: number,
    tag: number = HELMET_REGION.shell,
  ) => steps.push({ shape, k: k0 * k, tag, carve: true });
  const outer = helmetSolid(style, k);
  if (style === 'classic') {
    // A cotton cycling cap: a crown of panels, a short brim flicked up
    add(
      intersect(
        [shell(outer, 0.0065 * k), halfSpace(P(0, 0.08, 0), [0.25, -1, 0])],
        0.004 * k,
      ),
      0,
    );
    add(
      intersect(
        [
          ellipsoid(
            P(0.118, 0.122, 0),
            scaled([0.055, 0.005, 0.072], k),
            basisEuler(0, 0, 0.42),
          ),
          halfSpace(P(0.092, 0, 0), [-1, 0, 0]),
        ],
        0.003 * k,
      ),
      0.006,
      HELMET_REGION.accent,
    );
    return new Sculpture(steps);
  }
  // The shell: a hollow 24 mm thick, its rim above the brows at the front
  // and down to the nape at the back
  const rim = halfSpace(P(0, 0.088, 0), [0.28, -1, 0]);
  add(intersect([shell(outer, 0.024 * k), rim], 0.006 * k), 0);
  if (style === 'aero') {
    // The tail, drawn out over the back
    add(
      roundCone(P(-0.12, 0.15, 0), P(-0.24, 0.118, 0), 0.06 * k, 0.01 * k),
      0.04,
    );
    // Two small ports at the brow
    for (const z of [-1, 1])
      carve(
        capsule(P(0.135, 0.13, z * 0.02), P(0.135, 0.13, z * 0.05), 0.007 * k),
        0.003,
      );
  } else {
    // Vents: long slots front to back over the top, cut through the shell
    for (const z of [0, -0.034, 0.034, -0.066, 0.066]) {
      const front = Math.abs(z) > 0.05 ? 0.07 : 0.1;
      const back = Math.abs(z) > 0.05 ? -0.07 : -0.1;
      const span = (front - back) / 3;
      for (let i = 0; i < 3; i += 1) {
        const x0 = front - i * span;
        const x1 = x0 - span * 0.72;
        carve(
          capsule(
            scaled(onRoad(x0, z, 0.002), k),
            scaled(onRoad(x1, z, 0.002), k),
            0.0135 * k,
          ),
          0.003,
        );
      }
    }
    // The brow's intake: two wide mouths over the forehead
    for (const z of [-1, 1])
      carve(
        capsule(
          P(0.125, 0.128, z * 0.012),
          P(0.115, 0.13, z * 0.05),
          0.0095 * k,
        ),
        0.003,
      );
    // A rear cradle under the back of the shell
    add(
      roundBox(P(-0.13, 0.06, 0), scaled([0.008, 0.008, 0.05], k), 0.006 * k),
      0.006,
      HELMET_REGION.strap,
    );
  }
  // Straps: from the rim before and behind each ear, joining under it, to the buckle
  for (const side of [1, -1]) {
    const junction = P(0.012, 0.04, side * 0.093);
    add(
      capsule(P(0.045, 0.1, side * 0.1), junction, 0.0026 * k),
      0.002,
      HELMET_REGION.strap,
    );
    add(
      capsule(P(-0.06, 0.075, side * 0.096), junction, 0.0026 * k),
      0.002,
      HELMET_REGION.strap,
    );
    add(
      capsule(junction, P(0.06, -0.04, side * 0.03), 0.0028 * k),
      0.002,
      HELMET_REGION.strap,
    );
  }
  add(
    roundBox(P(0.064, -0.045, 0), scaled([0.007, 0.006, 0.013], k), 0.003 * k),
    0.003,
    HELMET_REGION.strap,
  );
  return new Sculpture(steps);
}

// Glasses ----------------------------------------------------------------

export interface GlassesSculpture {
  frame: Sculpture;
  lens: Sculpture;
}

export function sculptGlasses(
  style: GlassesStyle,
  index: number,
  k: number,
): GlassesSculpture | null {
  if (style === 'none') return null;
  const eye = eyes(index, k);
  const P = (x: number, y: number, z: number): Vec3 => [x * k, y * k, z * k];
  const frame: Step[] = [];
  const lens: Step[] = [];
  const y0 = eye.centres[0].y / k;
  // The arms back over the ears
  for (const side of [1, -1])
    frame.push({
      shape: roundCone(
        P(0.1, y0 + 0.012, side * 0.072),
        P(-0.01, y0 + 0.004, side * 0.091),
        0.0026 * k,
        0.002 * k,
      ),
      k: 0,
      tag: 0,
    });
  if (style === 'round') {
    for (const c of eye.centres) {
      const side = Math.sign(c.z);
      const centre: Vec3 = [0.126 * k, c.y, c.z * 1.08];
      const b = basisAlong([1, 0, side * 0.12]);
      frame.push({
        shape: torus(centre, 0.021 * k, 0.0022 * k, b),
        k: 0.001 * k,
        tag: 0,
      });
      lens.push({
        shape: ellipsoid(centre, scaled([0.0014, 0.0205, 0.0205], k), b),
        k: 0,
        tag: 0,
      });
      frame.push({
        shape: capsule(
          [0.124 * k, c.y + 0.004 * k, side * 0.058 * k],
          P(0.1, y0 + 0.012, side * 0.072),
          0.0022 * k,
        ),
        k: 0.002 * k,
        tag: 0,
      });
    }
    frame.push({
      shape: capsule(
        P(0.128, y0 + 0.007, -0.015),
        P(0.128, y0 + 0.007, 0.015),
        0.0022 * k,
      ),
      k: 0.002 * k,
      tag: 0,
    });
    return { frame: new Sculpture(frame), lens: new Sculpture(lens) };
  }
  // Wrap and shield: lenses curved round the face on a sphere, clear of
  // the eyes by a couple of centimetres
  const centre: Vec3 = P(-0.01, y0 + 0.004, 0);
  const radius = 0.148 * k;
  const curved = shell(sphere(centre, radius), 0.0028 * k);
  // One sweep over both eyes, its bottom edge rising over the nose; the
  // shield taller and wider
  const tall = style === 'shield' ? 0.033 : 0.025;
  const outline = ellipsoid(
    P(0.13, y0 - 0.002, 0),
    scaled([0.2, tall, style === 'shield' ? 0.096 : 0.088], k),
  );
  const front = halfSpace(P(0.07, 0, 0), [-1, 0, 0]);
  lens.push({
    shape: intersect([curved, front, outline], 0.002 * k),
    k: 0,
    tag: 0,
  });
  // Cut over the nose
  lens.push({
    shape: roundCone(
      P(0.17, y0 - 0.012, 0),
      P(0.12, y0 - 0.05, 0),
      0.009 * k,
      0.03 * k,
    ),
    k: 0.004 * k,
    tag: 0,
    carve: true,
  });
  // The frame: a rim along the lens's top edge, following its curve
  const rimOutline = ellipsoid(
    P(0.13, y0 - 0.002, 0),
    scaled(
      [0.2, tall + 0.003, (style === 'shield' ? 0.096 : 0.088) + 0.003],
      k,
    ),
  );
  frame.push({
    shape: intersect(
      [
        shell(sphere(centre, radius + 0.0012 * k), 0.0055 * k),
        front,
        rimOutline,
        halfSpace(P(0, y0 + tall * 0.45, 0), [0, -1, 0]),
      ],
      0.0015 * k,
    ),
    k: 0.003 * k,
    tag: 0,
  });
  return { frame: new Sculpture(frame), lens: new Sculpture(lens) };
}
