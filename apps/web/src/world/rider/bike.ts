import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import type { BikeFit, BikeModel, BikeSpec } from './spec';
import {
  type Section,
  circle,
  ellipse,
  kamm,
  prepare,
  revolve,
  rounded,
  sweep,
} from './sweep';

/**
 * Road bikes, built from their geometry the way a frame builder draws one:
 * the rear axle, the bottom bracket dropped below it, the head tube placed
 * by stack and reach, the fork by its rake, the saddle up the seat tube's
 * line. Five frames (aero, climber, endurance, steel classic, gravel), five
 * wheelsets, four treads, in three sizes; every part a smooth, bevelled
 * shape, painted with a clear coat, its metal parts metallic.
 *
 * The bike points along +x, its wheels stand on y = 0, its middle plane is
 * z = 0; left is +z, so the drivetrain is on the -z side. Parts are merged
 * per material and per moving group (frame, cranks, each pedal, each
 * wheel): about twenty draws.
 */

const srgb = (hex: number) =>
  new THREE.Color().setHex(hex, THREE.SRGBColorSpace);
const v3 = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
const deg = (d: number) => (d * Math.PI) / 180;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The logo's four colours, the echo stripes of the down tube */
const ECHO = [0x6ec1fc, 0xd078f7, 0xff8c5c, 0x4cffa9].map(srgb);
const WHITE = srgb(0xffffff);
const BEAD_SEAT = 0.311;
/** The disc rotors' plane, left of the wheel's middle */
const ROTOR_Z = 0.044;

type Material =
  | 'paint'
  | 'carbon'
  | 'alloy'
  | 'black'
  | 'steel'
  | 'rubber'
  | 'tape'
  | 'saddle'
  | 'bottle';

/** Geometries sorted by material, merged into one mesh each */
class Parts {
  private readonly lists = new Map<Material, THREE.BufferGeometry[]>();

  add(
    material: Material,
    geometry: THREE.BufferGeometry,
    colour?: THREE.Color,
  ) {
    const list = this.lists.get(material) ?? [];
    list.push(prepare(geometry, colour));
    this.lists.set(material, list);
  }

  build(materials: Record<Material, THREE.Material>, name: string) {
    const group = new THREE.Group();
    group.name = name;
    for (const [material, list] of this.lists) {
      const mesh = new THREE.Mesh(mergeGeometries(list)!, materials[material]);
      mesh.name = `${name}:${material}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }
}

/** The frame's numbers, all in m and rad, and the points they place */
interface Layout {
  wheelRadius: number;
  tyreWidth: number;
  rimHalf: number;
  rearAxle: THREE.Vector3;
  frontAxle: THREE.Vector3;
  bb: THREE.Vector3;
  headTop: THREE.Vector3;
  headBottom: THREE.Vector3;
  /** Down the steering axis */
  steer: THREE.Vector3;
  /** Up the seat tube */
  seatDir: THREE.Vector3;
  seatTop: THREE.Vector3;
  saddle: THREE.Vector3;
  barClamp: THREE.Vector3;
  barWidth: number;
  flare: number;
  crank: number;
  rearSpacing: number;
}

function layout(spec: BikeSpec): Layout {
  const size = { S: 0, M: 1, L: 2 }[spec.size];
  const pick = (s: number, m: number, l: number) => [s, m, l][size];
  const { frame } = spec;
  // The tyre on its rim decides the wheel's height
  const tyreWidth = Math.min(45, Math.max(23, spec.tyreWidth)) / 1000;
  const rimHalf =
    (tyreWidth > 0.034 ? 0.0135 : 0.0125) + (frame === 'aero' ? 0.0015 : 0);
  const { radius: wheelRadius } = tyreProfile(rimHalf, tyreWidth);

  let stack = pick(0.535, 0.56, 0.585);
  let reach = pick(0.376, 0.386, 0.396);
  let headTube = pick(0.12, 0.145, 0.17);
  let chainstay = 0.408;
  let drop = 0.07;
  let head = deg(pick(72.5, 73, 73.5));
  let seat = deg(pick(74, 73.5, 73));
  let rake = 0.045;
  if (frame === 'endurance') {
    stack += 0.028;
    reach -= 0.008;
    headTube += 0.03;
    chainstay = 0.415;
    head -= deg(1);
  }
  if (frame === 'classic') {
    head = deg(73);
    seat = deg(73);
    chainstay = 0.415;
    stack -= 0.01;
  }
  if (frame === 'gravel') {
    chainstay = 0.425;
    drop = 0.076;
    head = deg(71);
    stack += 0.02;
    reach -= 0.004;
    headTube += 0.015;
    rake = 0.05;
  }
  const rearAxle = v3(0, wheelRadius);
  const bb = v3(Math.sqrt(chainstay ** 2 - drop ** 2), wheelRadius - drop);
  const headTop = bb.clone().add(v3(reach, stack));
  const steer = v3(Math.cos(head), -Math.sin(head));
  const headBottom = headTop.clone().addScaledVector(steer, headTube);
  // The fork puts the axle `rake` ahead of the steering axis, at wheel height
  const forward = v3(Math.sin(head), Math.cos(head));
  const k = (headTop.y + rake * forward.y - wheelRadius) / Math.sin(head);
  const frontAxle = headTop
    .clone()
    .addScaledVector(steer, k)
    .addScaledVector(forward, rake);
  frontAxle.y = wheelRadius;
  const seatDir = v3(-Math.cos(seat), Math.sin(seat));
  // The top tube: level on the classic, sloping on the others
  const seatTube =
    frame === 'classic'
      ? (headTop.y - 0.02 - bb.y) / Math.sin(seat)
      : pick(0.44, 0.48, 0.52) - (frame === 'gravel' ? 0.03 : 0);
  const seatTop = bb.clone().addScaledVector(seatDir, seatTube);
  const saddleHeight = pick(0.69, 0.73, 0.77);
  const saddle = bb.clone().addScaledVector(seatDir, saddleHeight);
  // The cockpit: spacers, then the stem out at a few degrees down
  const stemFrom = headTop.clone().addScaledVector(steer, -0.035);
  const stemLength = pick(0.09, 0.1, 0.11);
  const barClamp =
    frame === 'classic'
      ? headTop.clone().addScaledVector(steer, -0.075).add(v3(stemLength, 0))
      : stemFrom
          .clone()
          .add(
            v3(stemLength * Math.cos(deg(-6)), stemLength * Math.sin(deg(-6))),
          );
  return {
    wheelRadius,
    tyreWidth,
    rimHalf,
    rearAxle,
    frontAxle,
    bb,
    headTop,
    headBottom,
    steer,
    seatDir,
    seatTop,
    saddle,
    barClamp,
    barWidth: pick(0.38, 0.4, 0.42) + (frame === 'gravel' ? 0.02 : 0),
    flare: frame === 'gravel' ? 0.045 : 0,
    crank: pick(0.17, 0.1725, 0.175),
    rearSpacing: frame === 'classic' || frame === 'climber' ? 0.065 : 0.071,
  };
}

/**
 * The tyre's cross-section on its rim: half an ellipse closing on the
 * beads, as wide as the tyre and a little less tall. Returns the profile
 * as (radius, z), from the left bead round to the right, and the radius
 * of the tread.
 */
function tyreProfile(rimHalf: number, width: number) {
  const a = width / 2;
  const b = (width / 2) * 1.02;
  const bead = Math.min(rimHalf * 0.86, a * 0.86);
  const start = Math.asin(bead / a);
  const centre = BEAD_SEAT + b * Math.cos(start);
  const profile: [number, number][] = [];
  const n = 40;
  for (let i = 0; i <= n; i += 1) {
    const phi = start + ((2 * Math.PI - 2 * start) * i) / n;
    profile.push([centre - b * Math.cos(phi), a * Math.sin(phi)]);
  }
  return { profile, radius: centre + b };
}

/** A section scaled up near both ends of a tube: a fillet into what it meets */
function flared(
  section: (t: number) => Section,
  length: number,
  amount: number,
  reach = 0.035,
) {
  return (t: number) => {
    const d = Math.min(t, 1 - t) * length;
    const s = 1 + amount * (1 - smooth(0, reach, d));
    return section(t).map(([a, b]) => [a * s, b * s] as [number, number]);
  };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** A sprocket or chainring: a toothed ring, `thickness` thick, centred on z = 0 */
function sprocket(teeth: number, thickness: number, inner: number) {
  const pitch = 0.0127 / (2 * Math.sin(Math.PI / teeth));
  const root = pitch - 0.0042;
  const tip = pitch + 0.0034;
  const per = 8;
  const shape = new THREE.Shape();
  for (let k = 0; k < teeth * per; k += 1) {
    const f = (k % per) / per;
    const a = (k / (teeth * per)) * Math.PI * 2;
    const bump = Math.max(0, Math.cos((f - 0.5) * Math.PI * 1.7)) ** 0.7;
    const r = lerp(root, tip, bump);
    if (k === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath();
  const hole = new THREE.Path();
  hole.absarc(0, 0, inner, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.0003,
    bevelSize: 0.0003,
    bevelSegments: 1,
    curveSegments: 32,
  });
  g.translate(0, 0, -thickness / 2);
  return { geometry: g, pitch };
}

/** A rounded box, centred */
function box(w: number, h: number, d: number, radius: number) {
  const shape = new THREE.Shape();
  const r = Math.min(radius, w / 2 - 1e-4, h / 2 - 1e-4);
  shape.moveTo(-w / 2 + r, -h / 2);
  shape.lineTo(w / 2 - r, -h / 2);
  shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  shape.lineTo(w / 2, h / 2 - r);
  shape.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
  shape.lineTo(-w / 2 + r, h / 2);
  shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
  shape.lineTo(-w / 2, -h / 2 + r);
  shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  const bevel = Math.min(r, d / 2 - 1e-4) * 0.8;
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(1e-4, d - 2 * bevel),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 3,
  });
  g.translate(0, 0, -(d - 2 * bevel) / 2);
  return g;
}

/**
 * A lug in the bike's plane: a boss round `centre` with arms reaching out
 * along `arms` (unit directions in xy), each `length` long and `half`
 * wide, the outline flowing round from one arm to the next, extruded
 * `depth` thick about z = 0 with rounded edges. Dropouts and fork ends:
 * one moulded piece the tubes grow out of, not a plate they stop on
 */
function lug(
  radius: number,
  arms: { dir: THREE.Vector3; length: number; half: number }[],
  depth: number,
) {
  const sorted = arms
    .map((a) => ({ ...a, angle: Math.atan2(a.dir.y, a.dir.x) }))
    .sort((a, b) => a.angle - b.angle);
  const shape = new THREE.Shape();
  const n = sorted.length;
  const point = (angle: number, r: number) =>
    new THREE.Vector2(Math.cos(angle) * r, Math.sin(angle) * r);
  for (let i = 0; i < n; i += 1) {
    const a = sorted[i];
    const next = sorted[(i + 1) % n];
    const d = new THREE.Vector2(a.dir.x, a.dir.y).normalize();
    const side = new THREE.Vector2(-d.y, d.x);
    // Along the arm out to its end, rounded across it, back along its far
    // side towards the boss
    const outA = d
      .clone()
      .multiplyScalar(a.length)
      .addScaledVector(side, -a.half);
    const outB = d
      .clone()
      .multiplyScalar(a.length)
      .addScaledVector(side, a.half);
    const tip = d.clone().multiplyScalar(a.length + a.half * 0.6);
    if (i === 0) shape.moveTo(outA.x, outA.y);
    else shape.lineTo(outA.x, outA.y);
    shape.quadraticCurveTo(tip.x, tip.y, outB.x, outB.y);
    // Round the boss to the next arm, the corner between them filled
    let gap = next.angle - a.angle;
    if (gap <= 0) gap += Math.PI * 2;
    const from = a.angle + Math.atan2(a.half, radius);
    const to = a.angle + gap - Math.atan2(next.half, radius);
    const nd = new THREE.Vector2(next.dir.x, next.dir.y).normalize();
    const nextStart = nd
      .clone()
      .multiplyScalar(next.length)
      .addScaledVector(new THREE.Vector2(-nd.y, nd.x), -next.half);
    if (to - from > 0.3) {
      const steps = Math.max(2, Math.round((to - from) / 0.35));
      const near = d
        .clone()
        .multiplyScalar(radius * 0.9)
        .addScaledVector(side, a.half);
      shape.quadraticCurveTo(
        near.x,
        near.y,
        point(from, radius).x,
        point(from, radius).y,
      );
      for (let k = 1; k <= steps; k += 1) {
        const p = point(from + ((to - from) * k) / steps, radius);
        shape.lineTo(p.x, p.y);
      }
      const farNear = nd
        .clone()
        .multiplyScalar(radius * 0.9)
        .addScaledVector(new THREE.Vector2(-nd.y, nd.x), -next.half);
      shape.quadraticCurveTo(farNear.x, farNear.y, nextStart.x, nextStart.y);
    } else {
      // Arms close together: a web between them
      const mid = point(a.angle + gap / 2, radius * 1.05);
      shape.quadraticCurveTo(mid.x, mid.y, nextStart.x, nextStart.y);
    }
  }
  shape.closePath();
  const bevel = Math.min(depth * 0.3, 0.0025);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: depth - 2 * bevel,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 6,
  });
  g.translate(0, 0, -(depth - 2 * bevel) / 2);
  return g;
}

/** A plain box, centred: for parts too small for a bevel to show */
const chip = (w: number, h: number, d: number) =>
  new THREE.BoxGeometry(w, h, d);

/** A thin round rod between two points */
function rod(a: THREE.Vector3, b: THREE.Vector3, radius: number, sides = 8) {
  const g = new THREE.CylinderGeometry(
    radius,
    radius,
    a.distanceTo(b),
    sides,
    1,
  );
  g.translate(0, a.distanceTo(b) / 2, 0);
  g.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(
      v3(0, 1, 0),
      b.clone().sub(a).normalize(),
    ),
  );
  g.translate(a.x, a.y, a.z);
  return g;
}

/** Points along an arc in the bike's plane */
function arc(
  centre: THREE.Vector3,
  radius: number,
  from: number,
  to: number,
  n: number,
  z = centre.z,
) {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / n;
    return v3(
      centre.x + Math.cos(a) * radius,
      centre.y + Math.sin(a) * radius,
      z,
    );
  });
}

function materials(spec: BikeSpec): Record<Material, THREE.Material> {
  const gloss = Math.min(1, Math.max(0, spec.gloss));
  const classic = spec.frame === 'classic';
  const physical = (options: THREE.MeshPhysicalMaterialParameters) =>
    new THREE.MeshPhysicalMaterial({ vertexColors: true, ...options });
  const carbon = physical({
    roughness: 0.34,
    metalness: 0.1,
    clearcoat: 0.8,
    clearcoatRoughness: 0.12,
  });
  // A twill weave under the clear coat, fading out before it would shimmer
  carbon.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBikeUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvBikeUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBikeUv;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec2 w = vBikeUv * vec2(320.0, 14.0);
  vec2 cell = floor(w);
  float twill = mod(cell.x + cell.y, 4.0) < 2.0 ? 1.0 : 0.0;
  float fade = clamp(1.4 - length(fwidth(w)) * 1.2, 0.0, 1.0);
  diffuseColor.rgb *= 1.0 + (twill - 0.5) * 0.16 * fade;
}`,
      );
  };
  carbon.customProgramCacheKey = () => 'bike-carbon';
  const rubber = physical({ roughness: 0.86, metalness: 0 });
  // Tread drawn as relief: a file pattern on the shoulders, sipes, or a
  // bare crown; u runs round the tyre (turns), v across it
  const tread = { file: 1, tread: 2, gravel: 3, slick: 0 }[spec.tyre];
  rubber.onBeforeCompile = (shader) => {
    shader.uniforms.uTread = { value: tread };
    shader.uniforms.uRound = { value: 2 * Math.PI * 0.33 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBikeUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvBikeUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec2 vBikeUv;
uniform int uTread;
uniform float uRound;
float bikeTreadHeight() {
  vec2 p = vec2(vBikeUv.x * uRound, (vBikeUv.y - 0.5) * 0.09);
  float across = abs(vBikeUv.y - 0.5);
  // Only on the tread: not on the bead, not on knobs (uv zero there)
  float onTread = step(0.02, vBikeUv.y) * (1.0 - smoothstep(0.24, 0.3, across));
  if (uTread == 1) {
    // File: a fine diamond knurl on the shoulders, the crown smooth
    vec2 d = vec2(p.x + p.y, p.x - p.y) / 0.0022;
    float knurl = min(abs(fract(d.x) - 0.5), abs(fract(d.y) - 0.5));
    return onTread * smoothstep(0.035, 0.09, across) * smoothstep(0.0, 0.12, knurl);
  }
  if (uTread == 2) {
    // Sipes: thin chevrons across the crown
    float chevron = fract((p.x + abs(p.y) * 1.6) / 0.012);
    return onTread * smoothstep(0.0, 0.12, abs(chevron - 0.5) - 0.06) ;
  }
  if (uTread == 3) {
    // Between the knobs: a fine texture on the casing
    return onTread * (0.6 + 0.4 * fract(sin(dot(floor(p / 0.0015), vec2(12.9898, 78.233))) * 43758.5453));
  }
  return 1.0;
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float bikeTread = bikeTreadHeight();
diffuseColor.rgb *= 0.78 + 0.22 * bikeTread;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  // Bump from the tread's height, 0.6 mm deep (Mikkelsen's surface gradient)
  vec3 dpdx = dFdx(-vViewPosition);
  vec3 dpdy = dFdy(-vViewPosition);
  vec2 dh = vec2(dFdx(bikeTread), dFdy(bikeTread)) * 0.0006;
  vec3 r1 = cross(dpdy, normal);
  vec3 r2 = cross(normal, dpdx);
  float det = dot(dpdx, r1);
  vec3 grad = sign(det) * (dh.x * r1 + dh.y * r2);
  normal = normalize(abs(det) * normal - grad);
}`,
      );
  };
  rubber.customProgramCacheKey = () => `bike-rubber-${tread}`;
  const tape = physical({ color: srgb(spec.barTape), roughness: 0.78 });
  // The wrap: overlapping turns of tape, a seam every 3 cm, spiralling
  tape.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBikeUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvBikeUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBikeUv;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  float turn = fract(vBikeUv.x / 0.03 + vBikeUv.y);
  float seam = smoothstep(0.0, 0.08, turn) * smoothstep(1.0, 0.85, turn);
  diffuseColor.rgb *= 0.72 + 0.28 * seam;
  // A fine perforation
  vec2 holes = fract(vec2(vBikeUv.x / 0.004, vBikeUv.y * 30.0)) - 0.5;
  float fade = clamp(1.5 - fwidth(vBikeUv.x / 0.004) * 2.0, 0.0, 1.0);
  diffuseColor.rgb *= 1.0 - 0.1 * fade * (1.0 - smoothstep(0.12, 0.2, length(holes)));
}`,
      );
  };
  tape.customProgramCacheKey = () => 'bike-tape';
  return {
    paint: physical({
      roughness: lerp(0.62, 0.22, gloss),
      metalness: 0.05,
      clearcoat: gloss,
      clearcoatRoughness: 0.06,
    }),
    carbon,
    alloy: classic
      ? physical({ color: srgb(0xc9ccd2), metalness: 1, roughness: 0.24 })
      : physical({ color: srgb(0x2a2c31), metalness: 0.55, roughness: 0.38 }),
    black: physical({ color: srgb(0x1c1d21), roughness: 0.55 }),
    steel: physical({ metalness: 1, roughness: 0.3 }),
    rubber,
    tape,
    saddle: physical({
      color: srgb(spec.saddle),
      roughness: 0.5,
      clearcoat: 0.25,
      clearcoatRoughness: 0.4,
    }),
    bottle: physical({ roughness: 0.32, clearcoat: 0.5 }),
  };
}

/** Rim cross-section (radius, z), closed, for a rim this deep */
function rimProfile(
  depth: number,
  half: number,
  box: boolean,
): [number, number][] {
  const top = BEAD_SEAT + 0.0035;
  const bed = BEAD_SEAT - depth;
  const side = box
    ? [
        [BEAD_SEAT - 0.002, half],
        [bed + 0.004, half * 0.95],
        [bed, half * 0.55],
      ]
    : [
        [BEAD_SEAT - 0.002, half],
        [BEAD_SEAT - depth * 0.35, half * 1.08],
        [BEAD_SEAT - depth * 0.7, half * 0.95],
        [BEAD_SEAT - depth * 0.9, half * 0.6],
        [bed, half * 0.25],
      ];
  const right = [...side]
    .reverse()
    .map(([r, z]) => [r, -z] as [number, number]);
  return [
    [top, half - 0.0008],
    ...(side as [number, number][]),
    [bed - 0.0012, 0],
    ...right,
    [top, -half + 0.0008],
    [BEAD_SEAT + 0.001, 0],
  ];
}

interface WheelOptions {
  front: boolean;
  spec: BikeSpec;
  lay: Layout;
  disc: boolean;
}

/** A wheel at the origin, its axle along z: rim, tyre, spokes, hub, rotor */
function wheel({ front, spec, lay, disc }: WheelOptions) {
  const parts = new Parts();
  const style = spec.wheels === 'disc' && front ? 'deep' : spec.wheels;
  const depth = {
    shallow: 0.025,
    mid: 0.045,
    deep: 0.06,
    disc: 0.06,
    spoked: 0.02,
  }[style];
  const half = lay.rimHalf;
  const rim = srgb(spec.rimColour);
  const accent = srgb(spec.accent);
  const brakeTrack = !disc;
  // Bands between the profile's break points: crisp, exactly as wide
  const within = (v: number, from: number, to: number) => v > from && v < to;
  const rimColour = (v: number) => {
    // The braking surface, ground lighter; an accent line on deep rims
    if (brakeTrack && (within(v, 0.01, 0.11) || within(v, 0.89, 0.99)))
      return rim.clone().lerp(WHITE, 0.22);
    if (depth >= 0.045 && (within(v, 0.254, 0.266) || within(v, 0.734, 0.746)))
      return accent;
    return rim;
  };
  const rimMaterial: Material = style === 'spoked' ? 'alloy' : 'carbon';
  if (style === 'disc') {
    // A lenticular disc from hub to rim
    const lens: [number, number][] = [];
    for (let i = 0; i <= 24; i += 1) {
      const r = lerp(0.03, BEAD_SEAT + 0.0035, i / 24);
      lens.push([r, half * 0.6 + 0.012 * (1 - (r / BEAD_SEAT) ** 2)]);
    }
    const back = [...lens]
      .reverse()
      .map(([r, z]) => [r, -z] as [number, number]);
    parts.add(
      'carbon',
      revolve([...lens, ...back], {
        segments: 128,
        closed: true,
        colour: (v) =>
          within(v, 0.24, 0.26) || within(v, 0.74, 0.76) ? accent : rim,
        breaks: [0.24, 0.26, 0.74, 0.76],
      }),
    );
  } else
    parts.add(
      rimMaterial,
      revolve(rimProfile(depth, half, style === 'spoked'), {
        segments: 128,
        closed: true,
        colour: rimColour,
        breaks: [0.01, 0.11, 0.89, 0.99, 0.254, 0.266, 0.734, 0.746],
      }),
    );
  // The tyre
  const { profile } = tyreProfile(half, lay.tyreWidth);
  const tan = srgb(0xc29a62);
  const rubber = srgb(0x1f1f23);
  parts.add(
    'rubber',
    revolve(profile, {
      segments: 200,
      colour: (v) => (spec.tanWall && Math.abs(v - 0.5) > 0.24 ? tan : rubber),
    }),
  );
  if (spec.tyre === 'gravel') {
    // Knobs: a centre row and staggered shoulder rows
    const knobs: THREE.BufferGeometry[] = [];
    const rows: [number, number, number, number][] = [
      // v along the profile, width, length, height
      [0.5, 0.009, 0.007, 0.0032],
      [0.39, 0.007, 0.008, 0.0036],
      [0.61, 0.007, 0.008, 0.0036],
      [0.3, 0.006, 0.008, 0.0038],
      [0.7, 0.006, 0.008, 0.0038],
    ];
    const n = 132;
    rows.forEach(([v, w, l, h], row) => {
      const i = Math.round(v * (profile.length - 1));
      const [r, z] = profile[i];
      const [r2, z2] = profile[Math.min(profile.length - 1, i + 1)];
      // The surface's outward normal in (r, z) at this point of the profile
      const nr = -(z2 - z);
      const nz = r2 - r;
      const nl = Math.hypot(nr, nz) || 1;
      for (let k = 0; k < n; k += 1) {
        const a = ((k + (row % 2 ? 0.5 : 0)) / n) * Math.PI * 2;
        const knob = chip(l, h, w);
        // Built along x (around), y (out), z (across): stood on the surface
        knob.rotateX(Math.atan2(nz / nl, nr / nl));
        knob.translate(
          0,
          r + (h / 2 - 0.0006) * (nr / nl),
          z + (h / 2 - 0.0006) * (nz / nl),
        );
        knob.rotateZ(a - Math.PI / 2);
        knobs.push(knob);
      }
    });
    parts.add(
      'rubber',
      mergeGeometries(knobs.map((g) => prepare(g, rubber)))!,
      rubber,
    );
  }
  // Hub: a barrel, two flanges, the axle's ends
  const flanges = front ? [0.034, -0.034] : [0.036, -0.021];
  const flangeR = style === 'spoked' ? 0.022 : 0.026;
  const spacing = front ? 0.05 : lay.rearSpacing;
  parts.add(
    'alloy',
    revolve(
      [
        [0.0, spacing],
        [0.006, spacing],
        [0.011, spacing - 0.002],
        [0.012, flanges[0] + 0.004],
        [flangeR, flanges[0] + 0.0015],
        [flangeR, flanges[0] - 0.0015],
        [0.016, flanges[0] - 0.004],
        [0.017, 0],
        [0.016, flanges[1] + 0.004],
        [flangeR, flanges[1] + 0.0015],
        [flangeR, flanges[1] - 0.0015],
        [0.012, flanges[1] - 0.004],
        [0.011, -spacing + 0.002],
        [0.006, -spacing],
        [0.0, -spacing],
      ],
      { segments: 40 },
    ),
  );
  // The axle's ends, outside the dropouts: on disc frames a thru-axle, its
  // head with a hex socket on the left, a nut on the right; on rim-brake
  // frames a quick release, its lever on the left
  const thru = spec.frame !== 'classic' && spec.frame !== 'climber';
  const outside = spacing + 0.005;
  parts.add(
    'black',
    revolve(
      thru
        ? [
            [0.0, outside],
            [0.0105, outside],
            [0.0105, outside + 0.008],
            [0.0085, outside + 0.0105],
            [0.0035, outside + 0.0105],
            [0.0035, outside + 0.006],
            [0.0, outside + 0.006],
          ]
        : [
            [0.0, outside],
            [0.009, outside],
            [0.0075, outside + 0.007],
            [0.0, outside + 0.007],
          ],
      { segments: 24 },
    ),
  );
  parts.add(
    'black',
    revolve(
      [
        [0.0, -outside],
        [0.0095, -outside],
        [0.0085, -outside - 0.006],
        [0.0, -outside - 0.006],
      ],
      { segments: 6 },
    ),
  );
  // The axle through the hub, between the ends
  parts.add(
    'steel',
    rod(v3(0, 0, -outside), v3(0, 0, outside), 0.0062, 12),
    srgb(0x55585e),
  );
  if (spec.frame === 'classic' || spec.frame === 'climber')
    parts.add(
      'alloy',
      sweep(
        [
          v3(0.0, 0, outside + 0.006),
          v3(0.02, -0.003, outside + 0.01),
          v3(0.05, -0.012, outside + 0.008),
        ],
        (t) => rounded(lerp(0.006, 0.012, t), 0.004, 0.0018, 2),
        { caps: true, lateral: v3(0, 0, 1) },
      ),
    );
  // Spokes
  if (style !== 'disc') {
    const count =
      style === 'spoked' ? 32 : style === 'shallow' ? 24 : front ? 20 : 24;
    const cross = style === 'spoked' ? 3 : front ? 0 : 2;
    const bladed = style !== 'spoked';
    const nipple = BEAD_SEAT - depth + 0.002;
    const spokes: THREE.BufferGeometry[] = [];
    for (let i = 0; i < count; i += 1) {
      const rimAngle = (i / count) * Math.PI * 2;
      const side = i % 2 ? 1 : 0;
      const lead = Math.floor(i / 2) % 2 ? 1 : -1;
      const hubAngle =
        rimAngle + lead * ((cross * 720) / count) * (Math.PI / 180) * 0.5;
      const a = v3(
        Math.cos(hubAngle) * flangeR * 0.85,
        Math.sin(hubAngle) * flangeR * 0.85,
        flanges[side],
      );
      const b = v3(Math.cos(rimAngle) * nipple, Math.sin(rimAngle) * nipple, 0);
      const length = a.distanceTo(b);
      const spoke = bladed
        ? box(0.0034, length, 0.0011, 0.0005).translate(0, length / 2, 0)
        : new THREE.CylinderGeometry(0.001, 0.001, length, 5, 1).translate(
            0,
            length / 2,
            0,
          );
      // The blade faces the wind: its flat side across the wheel's plane
      const dir = b.clone().sub(a).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(v3(0, 1, 0), dir);
      spoke.applyQuaternion(q).translate(a.x, a.y, a.z);
      spokes.push(spoke);
    }
    parts.add(
      style === 'spoked' ? 'alloy' : 'steel',
      mergeGeometries(spokes.map((g) => prepare(g)))!,
      style === 'spoked' ? undefined : srgb(0x2a2b30),
    );
  }
  // The valve
  parts.add(
    'alloy',
    rod(
      v3(BEAD_SEAT - depth, 0, 0),
      v3(BEAD_SEAT - depth - 0.014, 0, 0),
      0.0028,
      10,
    ),
  );
  if (disc) {
    // A rotor on the left, spider to the hub
    const shape = new THREE.Shape();
    shape.absarc(0, 0, front ? 0.08 : 0.07, 0, Math.PI * 2, false);
    const inner = new THREE.Path();
    inner.absarc(0, 0, front ? 0.064 : 0.054, 0, Math.PI * 2, true);
    shape.holes.push(inner);
    // Cooling holes round the braking band
    for (let k = 0; k < 18; k += 1) {
      const a = (k / 18) * Math.PI * 2;
      const r = front ? 0.072 : 0.062;
      const hole = new THREE.Path();
      hole.absarc(
        Math.cos(a) * r,
        Math.sin(a) * r,
        0.0028,
        0,
        Math.PI * 2,
        true,
      );
      shape.holes.push(hole);
    }
    const rotor = new THREE.ExtrudeGeometry(shape, {
      depth: 0.0018,
      bevelEnabled: false,
      curveSegments: 32,
    });
    rotor.translate(0, 0, ROTOR_Z - 0.0009);
    parts.add('steel', rotor, srgb(0xb9bcc2));
    // The carrier: a centre-lock spline on the hub, its lockring, holding
    // the rotor's arms
    parts.add(
      'steel',
      revolve(
        [
          [0.011, ROTOR_Z - 0.008],
          [0.024, ROTOR_Z - 0.006],
          [0.024, ROTOR_Z + 0.0015],
          [0.011, ROTOR_Z + 0.0015],
        ],
        { segments: 32, closed: true },
      ),
      srgb(0x55585e),
    );
    parts.add(
      'black',
      revolve(
        [
          [0.0085, ROTOR_Z + 0.0015],
          [0.0165, ROTOR_Z + 0.0015],
          [0.0165, ROTOR_Z + 0.0055],
          [0.0085, ROTOR_Z + 0.0055],
        ],
        { segments: 24, closed: true },
      ),
    );
    for (let k = 0; k < 6; k += 1) {
      const a = (k / 6) * Math.PI * 2;
      const r1 = front ? 0.066 : 0.056;
      parts.add(
        'steel',
        sweep(
          [
            v3(Math.cos(a) * 0.022, Math.sin(a) * 0.022, ROTOR_Z),
            v3(
              Math.cos(a + 0.18) * (r1 * 0.6),
              Math.sin(a + 0.18) * (r1 * 0.6),
              ROTOR_Z,
            ),
            v3(Math.cos(a + 0.28) * r1, Math.sin(a + 0.28) * r1, ROTOR_Z),
          ],
          (t) => rounded(0.0018, lerp(0.009, 0.006, t), 0.0008, 2),
          { caps: true, lateral: v3(0, 0, 1) },
        ),
        srgb(0x55585e),
      );
    }
  }
  if (!front) {
    // The cassette, on the drive side: 11 sprockets, biggest inboard
    const teeth =
      spec.frame === 'gravel'
        ? [11, 12, 13, 14, 16, 18, 20, 22, 25, 28, 34]
        : [11, 12, 13, 14, 15, 17, 19, 21, 24, 27, 30];
    teeth.forEach((t, k) => {
      const { geometry } = sprocket(t, 0.0018, 0.017);
      geometry.translate(0, 0, -0.0635 + k * 0.0037);
      parts.add('steel', geometry, k % 2 ? srgb(0xa8abb1) : srgb(0x8e9197));
    });
    parts.add('black', rod(v3(0, 0, -0.024), v3(0, 0, -0.066), 0.017, 24));
  }
  return parts;
}

/** The handlebar's centreline, left side (z > 0), from the clamp out to the drop's end */
function barPath(lay: Layout, side: 1 | -1) {
  const w = lay.barWidth / 2;
  const f = lay.flare;
  const c = lay.barClamp;
  const p = (x: number, y: number, z: number) => v3(c.x + x, c.y + y, side * z);
  return [
    p(0, 0, 0),
    p(0, 0, 0.1),
    p(0.004, 0, w - 0.05),
    p(0.035, -0.002, w - 0.012),
    p(0.075, -0.012, w),
    p(0.09, -0.045, w + f * 0.3),
    p(0.078, -0.095, w + f * 0.7),
    p(0.035, -0.125, w + f),
    p(-0.025, -0.128, w + f),
    p(-0.07, -0.126, w + f * 1.05),
  ];
}

export function buildBike(spec: BikeSpec): BikeModel {
  const lay = layout(spec);
  const mats = materials(spec);
  const frame = new Parts();
  const crank = new Parts();
  const { frame: style } = spec;
  const aero = style === 'aero';
  const classic = style === 'classic';
  const disc = style === 'aero' || style === 'endurance' || style === 'gravel';
  const paint = srgb(spec.frameColour);
  const accent = srgb(spec.accent);
  const carbon = !classic;
  const fillet = carbon ? 0.2 : 0;

  // ---- The frame's tubes
  const tube = (
    from: THREE.Vector3,
    to: THREE.Vector3,
    section: (t: number) => Section,
    options: {
      through?: THREE.Vector3[];
      colour?: (t: number) => THREE.Color;
      breaks?: number[];
      flare?: number;
      caps?: boolean;
    } = {},
  ) => {
    const path = [from, ...(options.through ?? []), to];
    let length = 0;
    for (let i = 1; i < path.length; i += 1)
      length += path[i].distanceTo(path[i - 1]);
    frame.add(
      'paint',
      sweep(path, flared(section, length, options.flare ?? fillet), {
        colour: options.colour ?? (() => paint),
        breaks: options.breaks,
        caps: options.caps ?? true,
        // The main tubes end inside the tubes they join: a dome there
        // would only stand out of them
        dome: 0,
      }),
    );
  };
  const lerpV = (a: THREE.Vector3, b: THREE.Vector3, t: number) =>
    a.clone().lerp(b, t);
  /**
   * The rubber grommet where a cable or a hose goes into the frame: a
   * collar round it at the tube's surface, so it is seen to go in
   */
  const port = (outside: THREE.Vector3, inside: THREE.Vector3) => {
    const at = lerpV(outside, inside, 0.55);
    const dir = inside.clone().sub(outside).normalize();
    frame.add(
      'black',
      revolve(
        [
          [0.0, -0.002],
          [0.0042, -0.002],
          [0.0048, 0.0],
          [0.0042, 0.002],
          [0.0, 0.002],
        ],
        { segments: 12 },
      )
        .applyQuaternion(
          new THREE.Quaternion().setFromUnitVectors(v3(0, 0, 1), dir),
        )
        .translate(at.x, at.y, at.z),
      srgb(0x141416),
    );
  };
  const { bb, headTop, headBottom, steer, seatTop, rearAxle, frontAxle } = lay;

  // Head tube: tapered, a teardrop on the aero frame; an accent band
  const headPath = [
    headTop.clone().addScaledVector(steer, -0.012),
    headBottom.clone().addScaledVector(steer, 0.012),
  ];
  frame.add(
    'paint',
    sweep(
      headPath,
      (t) =>
        aero
          ? kamm(0.048 + t * 0.006, 0.075, 1)
          : classic
            ? circle(0.0165, 24)
            : circle(lerp(0.024, 0.03, t), 24),
      {
        colour: (t) => (t > 0.2 && t < 0.32 ? accent : paint),
        breaks: [0.2, 0.32],
        caps: true,
        dome: 0,
      },
    ),
  );
  // Down tube: wide, the echo stripes near the bottom bracket
  const downTop = headBottom.clone().addScaledVector(steer, -0.035);
  const stripes = [0.1, 0.13, 0.135, 0.165, 0.17, 0.2, 0.205, 0.235];
  const downColour = (t: number) => {
    for (let k = 0; k < 4; k += 1)
      if (t >= stripes[k * 2] && t < stripes[k * 2 + 1]) return ECHO[k];
    // A thin accent pinstripe further up
    if (t > 0.62 && t < 0.635) return accent;
    return paint;
  };
  tube(
    bb,
    downTop,
    (t) =>
      aero
        ? kamm(lerp(0.058, 0.05, t), 0.062, -1)
        : classic
          ? circle(0.0145, 22)
          : ellipse(lerp(0.058, 0.046, t), lerp(0.05, 0.044, t), 26),
    { colour: downColour, breaks: [...stripes, 0.62, 0.635] },
  );
  // Seat tube: an airfoil hugging the wheel on the aero frame
  const seatPath = aero
    ? [bb, lerpV(bb, seatTop, 0.35).add(v3(0.01, 0)), seatTop]
    : [bb, seatTop];
  tube(
    seatPath[0],
    seatPath[seatPath.length - 1],
    (t) =>
      aero
        ? kamm(0.034, lerp(0.06, 0.05, t), -1)
        : classic
          ? circle(0.0143, 22)
          : circle(lerp(0.02, 0.0165, t), 24),
    { through: seatPath.slice(1, -1) },
  );
  // Top tube
  const topEnd = headTop.clone().addScaledVector(steer, 0.03);
  tube(seatTop.clone().addScaledVector(lay.seatDir, -0.012), topEnd, (t) =>
    aero
      ? ellipse(lerp(0.036, 0.042, t), 0.03, 24)
      : classic
        ? circle(0.0128, 20)
        : ellipse(lerp(0.03, 0.036, t), lerp(0.028, 0.032, t), 24),
  );
  // Bottom bracket shell, across
  frame.add(
    'paint',
    sweep(
      [v3(bb.x, bb.y, -0.044), v3(bb.x, bb.y, 0.044)],
      () => circle(classic ? 0.019 : 0.024, 28),
      {
        lateral: v3(1, 0, 0),
        caps: true,
        colour: () => paint,
      },
    ),
  );
  // The bottom bracket's cups, dark, either side of the shell
  for (const side of [1, -1])
    frame.add(
      'black',
      revolve(
        [
          [0.0128, side * 0.0435],
          [0.0215, side * 0.0435],
          [0.0215, side * 0.0515],
          [0.0128, side * 0.0515],
        ],
        { segments: 32, closed: true },
      ).translate(bb.x, bb.y, 0),
    );
  // Stays, each side: chainstays from the shell, seat stays from the seat
  // tube (dropped on the aero frame), meeting at the dropouts
  const stayTop = aero
    ? lerpV(bb, seatTop, 0.72)
    : seatTop.clone().addScaledVector(lay.seatDir, -0.03);
  for (const side of [1, -1]) {
    // The stays end inside the dropout, whose outer face the axle's head
    // bears on
    const dropout = v3(
      rearAxle.x,
      rearAxle.y,
      side * (lay.rearSpacing - 0.005),
    );
    const chainFrom = v3(bb.x - 0.02, bb.y + 0.004, side * 0.034);
    const chainMid = v3(
      lerp(bb.x, rearAxle.x, 0.45),
      lerp(bb.y, rearAxle.y, 0.45) - (style === 'endurance' ? 0.006 : 0),
      side * (lay.tyreWidth / 2 + 0.017),
    );
    frame.add(
      'paint',
      sweep(
        [chainFrom, chainMid, dropout.clone().add(v3(0.008, 0.004))],
        flared(
          (t) => ellipse(lerp(0.022, 0.013, t), lerp(0.03, 0.016, t), 18),
          0.4,
          fillet,
        ),
        {
          colour: () => paint,
          caps: true,
        },
      ),
    );
    const seatFrom = v3(stayTop.x - 0.008, stayTop.y, side * 0.012);
    const seatMid = v3(
      lerp(stayTop.x, rearAxle.x, 0.5) + (style === 'endurance' ? 0.012 : 0),
      lerp(stayTop.y, rearAxle.y, 0.5),
      side * (lay.tyreWidth / 2 + 0.02),
    );
    frame.add(
      'paint',
      sweep(
        [seatFrom, seatMid, dropout.clone().add(v3(-0.004, 0.014))],
        flared(
          (t) =>
            aero
              ? kamm(0.014, lerp(0.026, 0.016, t), 1)
              : ellipse(lerp(0.016, 0.012, t), lerp(0.018, 0.012, t), 16),
          0.4,
          fillet * 0.6,
        ),
        {
          colour: (t) => (t > 0.9 ? accent : paint),
          breaks: [0.9],
          caps: true,
        },
      ),
    );
    // The dropout: a boss round the axle the two stays grow out of, and
    // on the drive side the derailleur's hanger reaching down behind it
    const toChain = chainMid.clone().sub(dropout).setZ(0).normalize();
    const toSeat = seatMid.clone().sub(dropout).setZ(0).normalize();
    const dropoutLug = lug(
      0.0135,
      [
        { dir: toChain, length: 0.032, half: 0.0085 },
        { dir: toSeat, length: 0.03, half: 0.0075 },
        ...(side < 0
          ? [{ dir: v3(-0.4, -1).normalize(), length: 0.03, half: 0.0065 }]
          : []),
      ],
      0.009,
    );
    dropoutLug.translate(
      rearAxle.x,
      rearAxle.y,
      side * (lay.rearSpacing - 0.0035),
    );
    frame.add('paint', dropoutLug, paint);
  }
  // Classic lugs: sleeves round the joints, in the accent colour
  if (classic) {
    const lug = (centre: THREE.Vector3, dir: THREE.Vector3, radius: number) =>
      frame.add(
        'paint',
        sweep(
          [
            centre.clone().addScaledVector(dir, -0.022),
            centre.clone().addScaledVector(dir, 0.022),
          ],
          (t) => circle(radius * (1 + 0.12 * Math.sin(t * Math.PI)), 20),
          { caps: true, colour: () => accent },
        ),
      );
    lug(headTop.clone().addScaledVector(steer, 0.02), steer, 0.0175);
    lug(headBottom.clone().addScaledVector(steer, -0.02), steer, 0.0175);
    lug(
      seatTop.clone().addScaledVector(lay.seatDir, -0.01),
      lay.seatDir,
      0.0155,
    );
  }
  // Fork: a crown under the head tube, two blades raked to the axle
  const crownCentre = headBottom.clone().addScaledVector(steer, 0.018);
  const legs = lay.tyreWidth / 2 + 0.014;
  // The crown: a smooth arch from one blade's shoulder over the tyre to the
  // other, its middle tucked up under the head tube; each blade then grows
  // straight out of its shoulder, so the fork reads as one moulded piece
  {
    const lean = v3(Math.sin(deg(73)), Math.cos(deg(73)));
    const at = (z: number) => {
      const f = Math.abs(z) / (legs + 0.004);
      // Higher in the middle, down onto the blades at the ends
      return crownCentre
        .clone()
        .addScaledVector(steer, 0.012 * f * f)
        .setZ(z);
    };
    frame.add(
      'paint',
      sweep(
        // Over each blade's top, rounded off into a shoulder
        Array.from({ length: 9 }, (_, i) =>
          at(lerp(-legs - 0.002, legs + 0.002, i / 8)),
        ),
        // A fat rounded section, deep fore and aft, fuller at the middle
        // where it meets the head tube's bottom bearing
        (t) => {
          const centre = Math.sin(Math.PI * t);
          const depth =
            (aero ? 0.07 : classic ? 0.032 : 0.052) * (0.7 + 0.3 * centre);
          const height = (aero ? 0.036 : 0.03) * (0.85 + 0.35 * centre);
          return ellipse(height, depth, 24);
        },
        { lateral: lean, caps: true, dome: 1, colour: () => paint },
      ),
    );
    if (!classic)
      // The bearing's cover: the head tube flaring down into the crown
      frame.add(
        'paint',
        sweep(
          [
            headBottom.clone().addScaledVector(steer, -0.01),
            crownCentre.clone().addScaledVector(steer, -0.004),
          ],
          (t) =>
            aero
              ? kamm(lerp(0.054, 0.06, t), lerp(0.075, 0.074, t), 1)
              : circle(lerp(0.03, 0.033, t), 24),
          { caps: true, dome: 0, colour: () => paint },
        ),
      );
  }
  for (const side of [1, -1]) {
    const top = crownCentre
      .clone()
      .addScaledVector(steer, 0.01)
      .setZ(side * legs);
    const end = v3(frontAxle.x, frontAxle.y + 0.004, side * 0.05);
    const mid = lerpV(top, end, 0.5).addScaledVector(
      v3(Math.sin(deg(73)), Math.cos(deg(73))),
      classic ? 0.012 : 0.004,
    );
    // The fork's end: a boss round the axle the blade grows out of
    const forkEnd = lug(
      0.012,
      [
        {
          dir: top.clone().sub(end).setZ(0).normalize(),
          length: 0.03,
          half: 0.0095,
        },
      ],
      0.009,
    );
    forkEnd.translate(frontAxle.x, frontAxle.y, side * 0.05);
    frame.add('paint', forkEnd, accent);
    frame.add(
      'paint',
      sweep(
        [top, mid, end],
        (t) =>
          aero
            ? kamm(lerp(0.026, 0.016, t), lerp(0.05, 0.026, t), 1)
            : classic
              ? ellipse(lerp(0.02, 0.012, t), lerp(0.028, 0.014, t), 16)
              : kamm(lerp(0.024, 0.015, t), lerp(0.036, 0.02, t), 1),
        {
          colour: (t) => (t > 0.86 ? accent : paint),
          breaks: [0.86],
          caps: true,
        },
      ),
    );
  }

  // ---- Cockpit: spacers, stem, bar, tape, hoods
  const stemFrom = headTop.clone().addScaledVector(steer, -0.035);
  const cockpit: Material = aero ? 'carbon' : 'alloy';
  const cockpitColour = aero ? srgb(0x1b1c20) : undefined;
  frame.add(
    cockpit,
    rod(
      headTop.clone().addScaledVector(steer, 0.004),
      stemFrom.clone().addScaledVector(steer, -0.012),
      0.0165,
      24,
    ),
    cockpitColour,
  );
  if (classic) {
    // A quill stem: up out of the head tube, then forward
    const rise = headTop.clone().addScaledVector(steer, -0.075);
    frame.add('alloy', rod(headTop, rise, 0.011, 18));
    frame.add(
      'alloy',
      sweep(
        [rise, rise.clone().add(v3(0.02, 0.008)), lay.barClamp],
        () => circle(0.0115, 18),
        { caps: true },
      ),
    );
  } else {
    // The stem; on the aero cockpit it runs into the bar's wing, one piece
    const stemTo = aero
      ? lay.barClamp.clone().add(v3(-0.012, 0.002))
      : lay.barClamp.clone();
    frame.add(
      cockpit,
      sweep(
        [stemFrom.clone().addScaledVector(steer, -0.004), stemTo],
        (t) =>
          aero
            ? kamm(0.034, lerp(0.05, 0.034, t), 1)
            : rounded(0.034, lerp(0.04, 0.034, t), 0.009),
        { caps: true },
      ),
      cockpitColour,
    );
    if (!aero) {
      // The faceplate round the bar, four bolts
      const c = lay.barClamp;
      frame.add(
        'alloy',
        box(0.012, 0.04, 0.046, 0.005).translate(c.x + 0.014, c.y, 0),
      );
      for (const dy of [-0.012, 0.012])
        for (const dz of [-0.014, 0.014])
          frame.add(
            'steel',
            rod(
              v3(c.x + 0.02, c.y + dy, dz),
              v3(c.x + 0.0225, c.y + dy, dz),
              0.0028,
              6,
            ),
            srgb(0x9a9da3),
          );
    }
  }
  if (!classic) {
    // The headset: a cover cone from the head tube onto the stem's clamp,
    // the clamp, and the top cap over the steerer. Swept upwards, an
    // airfoil's nose is on the section's negative side to face forward
    const up = steer.clone().negate();
    const along = (d: number) => headTop.clone().addScaledVector(up, d);
    frame.add(
      aero ? 'paint' : 'black',
      sweep(
        [along(0.011), along(0.02)],
        (t) =>
          aero
            ? kamm(lerp(0.047, 0.037, t), lerp(0.072, 0.047, t), -1)
            : circle(lerp(0.0255, 0.0208, t), 24),
        { caps: true, colour: aero ? () => paint : undefined },
      ),
      aero ? undefined : srgb(0x1b1c20),
    );
    // The stem's clamp round the steerer, as tall as the stem is deep
    frame.add(
      cockpit,
      sweep(
        [along(0.0195), along(0.0525)],
        () => (aero ? kamm(0.037, 0.047, -1) : circle(0.0205, 28)),
        { caps: true, lateral: v3(0, 0, 1) },
      ),
      cockpitColour,
    );
    if (!aero)
      // Its two pinch bolts at the back
      for (const d of [0.028, 0.044]) {
        const at = along(d).add(v3(-0.02, 0));
        frame.add(
          'steel',
          rod(at.clone().setZ(-0.008), at.clone().setZ(0.008), 0.0028, 6),
          srgb(0x9a9da3),
        );
      }
    const cap = revolve(
      [
        [0.0, 0.0],
        [0.0172, 0.0],
        [0.0172, 0.003],
        [0.012, 0.0055],
        [0.0, 0.0055],
      ],
      { segments: 24 },
    ).applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(v3(0, 0, 1), up),
    );
    const capAt = along(0.0525);
    frame.add('black', cap.translate(capAt.x, capAt.y, 0));
  }
  const hoods: THREE.Vector3[] = [];
  const drops: THREE.Vector3[] = [];
  for (const side of [1, -1] as const) {
    const path = barPath(lay, side);
    // The bar itself; flat, winged tops on the aero cockpit
    frame.add(
      cockpit,
      sweep(
        path,
        (t) =>
          aero && t < 0.3
            ? kamm(0.024, lerp(0.05, 0.026, smooth(0.15, 0.3, t)), 1)
            : circle(t < 0.08 ? 0.0159 : 0.0119, 18),
        { caps: true },
      ),
      cockpitColour,
    );
    // Tape from the tops over the bend to the drop's end. On the tops it is
    // finished as a mechanic does: a band of finishing tape, the wrap
    // tapering down onto the bar so no edge stands open
    const taped = path.slice(2);
    let tapeLength = 0;
    for (let i = 1; i < taped.length; i += 1)
      tapeLength += taped[i].distanceTo(taped[i - 1]);
    const band = 0.014 / tapeLength;
    frame.add(
      'tape',
      sweep(
        taped,
        (t) =>
          circle(
            t < band
              ? lerp(0.0126, 0.0133, smooth(0, band * 0.4, t))
              : lerp(0.0136, 0.0145, smooth(band, band * 2.2, t)),
            20,
          ),
        {
          caps: true,
          colour: (t) => (t < band ? srgb(0x2a2a2e) : WHITE),
          breaks: [band],
        },
      ),
    );
    // End plug in the accent colour
    const end = path[path.length - 1];
    const before = path[path.length - 2];
    frame.add(
      'paint',
      rod(
        end,
        end
          .clone()
          .add(end.clone().sub(before).normalize().multiplyScalar(0.006)),
        0.0148,
        18,
      ),
      accent,
    );
    // The hood: the lever's body clamped over the bar where it turns down,
    // long and a little waisted, rising to the horn at its front; the
    // blade hanging from under the horn, following the drop down
    const c = lay.barClamp;
    const w = lay.barWidth / 2;
    const at = (x: number, y: number, dz = 0) =>
      v3(c.x + x, c.y + y, side * (w + dz));
    const hoodColour = srgb(0x1a1b1f);
    frame.add(
      'black',
      sweep(
        [at(0.05, -0.005), at(0.075, -0.001), at(0.1, 0.006), at(0.118, 0.013)],
        (t) => {
          // Wrapping the bar at its back, a waist for the hand, fuller at
          // the front where the lever's mechanism is
          const waist = 1 - 0.12 * Math.sin(Math.PI * Math.min(1, t * 1.6));
          const height = lerp(0.032, 0.038, smooth(0.5, 1, t)) * waist;
          const width = lerp(0.03, 0.026, t) * waist;
          return rounded(width, height, Math.min(width, height) * 0.42, 5);
        },
        { caps: true, dome: 0.8 },
      ),
      hoodColour,
    );
    // The horn: up and a little forward off the front, rounded off
    frame.add(
      'black',
      sweep(
        [at(0.112, 0.016), at(0.124, 0.03), at(0.128, 0.039)],
        (t) => rounded(lerp(0.022, 0.014, t), lerp(0.026, 0.012, t), 0.005, 4),
        { caps: true, dome: 1 },
      ),
      hoodColour,
    );
    // The blade, from inside the body's front down along the drop
    frame.add(
      'alloy',
      sweep(
        [
          at(0.112, -0.002),
          at(0.122, -0.03),
          at(0.117, -0.065, lay.flare * 0.3),
          at(0.1, -0.1, lay.flare * 0.6),
        ],
        (t) => rounded(lerp(0.012, 0.009, t), lerp(0.02, 0.013, t), 0.004, 4),
        { caps: true, dome: 1 },
      ),
      aero ? srgb(0x1b1c20) : undefined,
    );
    hoods.push(v3(c.x + 0.075, c.y + 0.035, side * w));
    drops.push(v3(c.x - 0.01, c.y - 0.128, side * (w + lay.flare)));
  }

  // ---- Seatpost and saddle
  const saddle = lay.saddle;
  const postTop = saddle.clone().addScaledVector(lay.seatDir, -0.055);
  frame.add(
    aero ? 'paint' : 'alloy',
    sweep(
      [seatTop.clone().addScaledVector(lay.seatDir, -0.03), postTop],
      () => (aero ? kamm(0.026, 0.046, -1) : circle(0.0136, 20)),
      { caps: true, colour: aero ? () => paint : undefined },
    ),
  );
  // The seatpost's head: a cradle under the rails, a plate over them, two
  // bolts down through both (the rails sit at y - 0.05, z ±0.021)
  const railY = saddle.y - 0.05;
  frame.add(
    'black',
    box(0.04, 0.008, 0.05, 0.0035).translate(postTop.x, railY - 0.007, 0),
  );
  frame.add(
    'black',
    box(0.034, 0.005, 0.05, 0.002).translate(postTop.x, railY + 0.0055, 0),
  );
  for (const dx of [-0.016, 0.016])
    frame.add(
      'steel',
      rod(
        v3(postTop.x + dx, railY + 0.009, 0),
        v3(postTop.x + dx, railY + 0.0115, 0),
        0.0034,
        6,
      ),
      srgb(0x9a9da3),
    );
  // Where the post enters the frame: a clamp collar round the seat tube,
  // its bolt at the back; a rubber wedge cover on the aero frame; a binder
  // bolt through the classic's lug
  const collarAt = (d: number) =>
    seatTop.clone().addScaledVector(lay.seatDir, d);
  if (aero)
    frame.add(
      'black',
      sweep([collarAt(-0.004), collarAt(0.004)], () => kamm(0.03, 0.052, -1), {
        caps: true,
        lateral: v3(0, 0, 1),
      }),
    );
  else if (!classic) {
    frame.add(
      'alloy',
      revolve(
        [
          [0.0137, -0.01],
          [0.0188, -0.01],
          [0.0188, 0.006],
          [0.0137, 0.006],
        ],
        { segments: 32, closed: true },
      )
        .applyQuaternion(
          new THREE.Quaternion().setFromUnitVectors(v3(0, 0, 1), lay.seatDir),
        )
        .translate(seatTop.x, seatTop.y, 0),
      srgb(0x1d1e22),
    );
  }
  if (!aero) {
    const binder = collarAt(classic ? -0.012 : -0.002).add(
      v3(-lay.seatDir.y, lay.seatDir.x).multiplyScalar(-0.022),
    );
    frame.add(
      'steel',
      rod(binder.clone().setZ(-0.009), binder.clone().setZ(0.009), 0.0032, 8),
      srgb(0x9a9da3),
    );
  }
  // The shell: a thin cambered shell, its back wide with rounded corners
  // kicking up a little, a gentle dip where the sit bones go, the wings
  // falling away at the sides, then a long narrow nose, level
  const saddleAt = (t: number) => {
    const x = saddle.x - 0.1 + t * 0.27;
    const kick = 0.006 * (1 - smooth(0, 0.3, t));
    const dip =
      -0.003 * Math.sin(Math.PI * Math.min(1, Math.max(0, (t - 0.15) / 0.55)));
    const tip = -0.004 * smooth(0.85, 1, t);
    return v3(x, saddle.y - 0.014 + kick + dip + tip);
  };
  const saddleWidth = (t: number) =>
    t < 0.35
      ? lerp(0.1, 0.142, Math.sin((Math.PI / 2) * Math.min(1, t / 0.2)))
      : lerp(0.142, 0.03, smooth(0.35, 0.92, t));
  frame.add(
    'saddle',
    sweep(
      Array.from({ length: 16 }, (_, i) => saddleAt(i / 15)),
      (t) => {
        const w = saddleWidth(t);
        const h = lerp(0.022, 0.015, t);
        // How far the sides fall away: most over the wide back
        const wing = 0.007 * (1 - smooth(0.3, 0.75, t));
        return Array.from({ length: 28 }, (_, k) => {
          const a = (k / 28) * Math.PI * 2;
          const c = Math.cos(a);
          const s = Math.sin(a);
          const x = Math.sign(c) * Math.abs(c) ** 0.45 * (w / 2);
          const y =
            s > 0
              ? (s ** 0.4 * h) / 2 - wing * Math.abs(c) ** 3
              : (-((-s) ** 1.6) * h) / 2 - wing * Math.abs(c) ** 3 * 0.6;
          return [x, y] as [number, number];
        });
      },
      { caps: true, dome: 1 },
    ),
  );
  for (const side of [1, -1]) {
    // Each rail's ends go up into the shell's underside, behind and in
    // the nose
    const back = saddleAt(0.1);
    const nose = saddleAt(0.82);
    const rail = [
      v3(back.x, back.y - 0.002, side * 0.034),
      v3(saddle.x - 0.03, saddle.y - 0.05, side * 0.021),
      v3(saddle.x + 0.06, saddle.y - 0.05, side * 0.021),
      v3(nose.x, nose.y - 0.002, side * 0.01),
    ];
    frame.add(
      'alloy',
      sweep(rail, () => circle(0.0035, 8), { caps: true }),
    );
  }

  // ---- Brakes
  const brakeColour = classic ? undefined : srgb(0x1d1e22);
  if (disc) {
    // Flat-mount calipers, as on the reference race bikes: the front one
    // bolted to the back of the left fork leg, the rear one on top of the
    // left chainstay, each straddling its rotor (z = ROTOR_Z) over the pads'
    // band, its hose running off into the leg or along the stay
    const caliper = (
      axle: THREE.Vector3,
      angle: number,
      radius: number,
      mountTo: THREE.Vector3,
      hoseTo: THREE.Vector3[],
    ) => {
      const at = v3(
        axle.x + Math.cos(angle) * radius,
        axle.y + Math.sin(angle) * radius,
        ROTOR_Z,
      );
      // The body: two halves either side of the rotor, joined over it
      const body = box(0.052, 0.024, 0.03, 0.007);
      body.rotateZ(angle + Math.PI / 2).translate(at.x, at.y, at.z + 0.002);
      frame.add('black', body);
      // The slot the rotor runs in, darker, cut in its inner face
      const out = v3(Math.cos(angle), Math.sin(angle));
      const slot = box(0.046, 0.006, 0.0042, 0.002);
      slot
        .rotateZ(angle + Math.PI / 2)
        .translate(at.x - out.x * 0.0095, at.y - out.y * 0.0095, ROTOR_Z);
      frame.add('black', slot, srgb(0x0c0c0e));
      // The mount: a broad foot from the body's outer half down into the
      // frame, as wide as the body, so the caliper sits on the leg or the
      // stay rather than beside it
      const boss = at.clone().setZ(ROTOR_Z + 0.01);
      const foot = mountTo.clone();
      frame.add(
        'black',
        sweep(
          [boss, lerpV(boss, foot, 0.6), foot],
          (t) => rounded(lerp(0.024, 0.018, t), lerp(0.04, 0.026, t), 0.007, 3),
          { caps: true, lateral: v3(0, 0, 1) },
        ),
      );
      // Two mounting bolts' heads on the outside
      for (const k of [-1, 1]) {
        const bolt = at
          .clone()
          .add(v3(-out.y * 0.015 * k, out.x * 0.015 * k, 0.0175));
        frame.add(
          'steel',
          rod(bolt, bolt.clone().setZ(bolt.z + 0.003), 0.0032, 6),
          srgb(0x9a9da3),
        );
      }
      // The hose, out of the caliper's top into the frame
      frame.add(
        'black',
        sweep(
          [at.clone().setZ(ROTOR_Z + 0.006), ...hoseTo],
          () => circle(0.0025, 8),
          { caps: true },
        ),
      );
      port(hoseTo[hoseTo.length - 2], hoseTo[hoseTo.length - 1]);
    };
    // Front: behind the left fork leg; its axle end at (frontAxle, z 0.05)
    const legDir = crownCentre.clone().sub(frontAxle).normalize();
    const frontAngle = Math.atan2(legDir.y, legDir.x) + deg(17);
    // The blade's middle line runs from z 0.05 at the axle to `legs` at the crown
    const forkLength = crownCentre.distanceTo(frontAxle);
    const legZ = (d: number) => lerp(0.05, legs, d / forkLength);
    const frontMount = frontAxle
      .clone()
      .addScaledVector(legDir, 0.07)
      .add(v3(-0.006, 0))
      .setZ(legZ(0.07) - 0.002);
    caliper(frontAxle, frontAngle, 0.071, frontMount, [
      frontAxle
        .clone()
        .addScaledVector(legDir, 0.115)
        .add(v3(-0.014, 0))
        .setZ(legZ(0.115) + 0.006),
      frontAxle
        .clone()
        .addScaledVector(legDir, 0.15)
        .add(v3(-0.004, 0))
        .setZ(legZ(0.15)),
    ]);
    // Rear: on top of the left chainstay, near the dropout
    const stayDir = v3(
      lay.bb.x - rearAxle.x,
      lay.bb.y - rearAxle.y,
    ).normalize();
    const rearAngle = Math.atan2(stayDir.y, stayDir.x) + deg(16);
    const stayZ = (d: number) =>
      lerp(
        lay.rearSpacing - 0.005,
        lay.tyreWidth / 2 + 0.017,
        Math.min(1, d / 0.224),
      );
    const rearMount = rearAxle
      .clone()
      .addScaledVector(stayDir, 0.062)
      .add(v3(0, 0.006))
      .setZ(stayZ(0.062) - 0.004);
    caliper(rearAxle, rearAngle, 0.061, rearMount, [
      rearAxle
        .clone()
        .addScaledVector(stayDir, 0.11)
        .add(v3(0, 0.016))
        .setZ(stayZ(0.11)),
      rearAxle
        .clone()
        .addScaledVector(stayDir, 0.17)
        .add(v3(0, 0.015))
        .setZ(stayZ(0.17)),
      // Into the stay through its port
      rearAxle
        .clone()
        .addScaledVector(stayDir, 0.2)
        .add(v3(0, 0.006))
        .setZ(stayZ(0.2)),
    ]);
  } else {
    // Dual-pivot calipers: a yoke over the tyre, bolted through the fork
    // crown or the stays' bridge; two arms reaching round the tyre down to
    // the pads on the rim's braking track; the quick-release on top
    const caliper = (
      axle: THREE.Vector3,
      toward: THREE.Vector3,
      /** Which way the caliper stands off its mount: 1 forward, -1 back */
      ahead: 1 | -1,
    ) => {
      const up = toward.clone().sub(axle).normalize();
      // In front of the crown, or behind the bridge
      const off = v3(up.y * ahead, -up.x * ahead);
      const centre = axle
        .clone()
        .addScaledVector(up, lay.wheelRadius + 0.016)
        .addScaledVector(off, 0.024);
      const dir = centre.clone().sub(axle).normalize();
      const turn = Math.atan2(dir.y, dir.x) + Math.PI / 2;
      // The bolt through the crown or the bridge, its nut on the far side
      const through = centre.clone().addScaledVector(off, -0.05);
      frame.add('steel', rod(centre, through, 0.0035, 8), srgb(0x9a9da3));
      frame.add(
        'steel',
        rod(through, through.clone().addScaledVector(off, -0.006), 0.005, 6),
        srgb(0x9a9da3),
      );
      // The yoke: across the tyre, rounded
      frame.add(
        'alloy',
        sweep(
          [
            centre.clone().setZ(-lay.tyreWidth / 2 - 0.006),
            centre.clone().setZ(lay.tyreWidth / 2 + 0.006),
          ],
          (t) =>
            rounded(0.016 + 0.006 * Math.sin(t * Math.PI), 0.022, 0.007, 3),
          { caps: true, lateral: dir },
        ),
        brakeColour,
      );
      for (const side of [1, -1]) {
        const pad = axle.clone().addScaledVector(dir, BEAD_SEAT - 0.006);
        pad.z = side * (lay.rimHalf + 0.0065);
        const shoulder = centre.clone();
        shoulder.z = side * (lay.tyreWidth / 2 + 0.008);
        // The arm: from the yoke's end, round the tyre's shoulder, down
        frame.add(
          'alloy',
          sweep(
            [
              shoulder.clone().addScaledVector(dir, 0.004),
              shoulder.clone().addScaledVector(dir, -0.01),
              pad
                .clone()
                .addScaledVector(dir, 0.012)
                .setZ(side * (lay.rimHalf + 0.011)),
            ],
            (t) =>
              rounded(lerp(0.012, 0.009, t), lerp(0.02, 0.014, t), 0.004, 3),
            { caps: true, lateral: dir },
          ),
          brakeColour,
        );
        // The shoe and its pad on the braking track
        const shoe = box(0.036, 0.012, 0.006, 0.0025);
        shoe
          .rotateZ(turn)
          .translate(pad.x, pad.y, side * (lay.rimHalf + 0.0095));
        frame.add('alloy', shoe, brakeColour);
        const block = box(0.032, 0.009, 0.005, 0.002);
        block
          .rotateZ(turn)
          .translate(pad.x, pad.y, side * (lay.rimHalf + 0.0045));
        frame.add('black', block);
      }
      // The quick-release lever lying on the yoke
      frame.add(
        'alloy',
        box(0.026, 0.006, 0.01, 0.0025)
          .rotateZ(turn)
          .translate(
            centre.x + dir.x * 0.011,
            centre.y + dir.y * 0.011,
            lay.tyreWidth / 2 + 0.004,
          ),
        brakeColour,
      );
    };
    caliper(frontAxle, crownCentre, 1);
    caliper(rearAxle, stayTop, -1);
    // The bridge between the seat stays the rear brake hangs from
    const bridge = rearAxle
      .clone()
      .addScaledVector(
        stayTop.clone().sub(rearAxle).normalize(),
        lay.wheelRadius + 0.03,
      );
    // From one stay's middle to the other's: where the stays are there,
    // read off their path (seat stays from stayTop to the dropouts, bowed
    // out to the tyre's width plus 2 cm half-way)
    const along =
      bridge.distanceTo(stayTop) / Math.max(1e-4, rearAxle.distanceTo(stayTop));
    const stayZ = lerp(0.012, lay.tyreWidth / 2 + 0.02, Math.min(1, along * 2));
    frame.add(
      'paint',
      sweep(
        [bridge.clone().setZ(-stayZ), bridge.clone().setZ(stayZ)],
        () => circle(0.006, 12),
        { caps: true, dome: 0, colour: () => paint },
      ),
    );
  }

  // ---- Drivetrain: rings and cranks turn; derailleurs and chain stay
  const ringTeeth = style === 'gravel' ? [46, 30] : [50, 34];
  const bigRing = sprocket(
    ringTeeth[0],
    0.004,
    0.0127 / (2 * Math.sin(Math.PI / ringTeeth[0])) - 0.016,
  );
  bigRing.geometry.translate(0, 0, -0.0445);
  crank.add('steel', bigRing.geometry, srgb(0x2c2e33));
  const smallRing = sprocket(
    ringTeeth[1],
    0.0035,
    0.0127 / (2 * Math.sin(Math.PI / ringTeeth[1])) - 0.012,
  );
  smallRing.geometry.translate(0, 0, -0.0405);
  crank.add('steel', smallRing.geometry, srgb(0x55585e));
  // The spider: four broad arms from the axle out to the rings' bolt
  // circle (110 mm), tapering, their outer face flush with the big ring's,
  // one of them hidden behind the crank arm as on a Shimano crankset
  const crankColour = aero ? srgb(0x1b1c20) : undefined;
  const bolts = 0.055;
  for (let k = 0; k < 4; k += 1) {
    const a = deg(45) + (k / 4) * Math.PI * 2;
    const shape = new THREE.Shape();
    shape.moveTo(0.014, -0.014);
    shape.quadraticCurveTo(0.035, -0.012, bolts + 0.004, -0.0075);
    shape.quadraticCurveTo(bolts + 0.01, 0, bolts + 0.004, 0.0075);
    shape.quadraticCurveTo(0.035, 0.012, 0.014, 0.014);
    shape.closePath();
    const arm = new THREE.ExtrudeGeometry(shape, {
      depth: 0.005,
      bevelEnabled: true,
      bevelThickness: 0.0012,
      bevelSize: 0.0012,
      bevelSegments: 2,
      curveSegments: 6,
    });
    arm.rotateZ(a).translate(0, 0, -0.0515);
    crank.add('alloy', arm, crankColour);
    // The chainring bolt through the arm's end
    const at = v3(Math.cos(a) * bolts, Math.sin(a) * bolts, 0);
    crank.add(
      'steel',
      rod(at.clone().setZ(-0.0535), at.clone().setZ(-0.0375), 0.0032, 8),
      srgb(0x8e9197),
    );
  }
  // The hub of the spider round the axle
  crank.add(
    'alloy',
    revolve(
      [
        [0.012, -0.046],
        [0.021, -0.047],
        [0.021, -0.055],
        [0.012, -0.056],
      ],
      { segments: 32, closed: true },
    ),
    crankColour,
  );
  const armSection = (t: number) =>
    rounded(0.013, lerp(0.034, 0.022, t), 0.006, 4);
  // Right arm forward along +x at angle 0, the left opposite
  crank.add(
    'alloy',
    sweep([v3(0, 0, -0.058), v3(lay.crank, 0, -0.06)], armSection, {
      caps: true,
      lateral: v3(0, 0, 1),
    }),
    crankColour,
  );
  crank.add(
    'alloy',
    sweep([v3(0, 0, 0.058), v3(-lay.crank, 0, 0.06)], armSection, {
      caps: true,
      lateral: v3(0, 0, 1),
    }),
    crankColour,
  );
  crank.add(
    'alloy',
    rod(v3(0, 0, -0.062), v3(0, 0, 0.062), 0.012, 20),
    crankColour,
  );
  // The crank bolt's cap on the left arm, the right arm's boss
  crank.add(
    'steel',
    rod(v3(0, 0, 0.0655), v3(0, 0, 0.068), 0.0115, 20),
    srgb(0x9a9da3),
  );
  crank.add(
    'alloy',
    rod(v3(0, 0, -0.064), v3(0, 0, -0.066), 0.013, 20),
    crankColour,
  );
  // The pedal threads' bosses at the arms' ends
  crank.add(
    'alloy',
    rod(v3(lay.crank, 0, -0.054), v3(lay.crank, 0, -0.067), 0.011, 16),
    crankColour,
  );
  crank.add(
    'alloy',
    rod(v3(-lay.crank, 0, 0.054), v3(-lay.crank, 0, 0.067), 0.011, 16),
    crankColour,
  );

  // Rear derailleur: under the cassette, its cage round two jockey wheels
  const chainZ = -0.045;
  const upper = rearAxle.clone().add(v3(0.004, -0.072, chainZ));
  const lower = rearAxle.clone().add(v3(0.03, -0.142, chainZ));
  for (const jockey of [upper, lower]) {
    const { geometry } = sprocket(11, 0.003, 0.004);
    geometry.translate(jockey.x, jockey.y, jockey.z);
    frame.add('black', geometry);
  }
  for (const plateZ of [chainZ - 0.0075, chainZ + 0.0075]) {
    const cage = box(upper.distanceTo(lower) + 0.046, 0.031, 0.0016, 0.0145);
    cage.rotateZ(Math.atan2(lower.y - upper.y, lower.x - upper.x));
    const mid = lerpV(upper, lower, 0.5);
    cage.translate(mid.x, mid.y, plateZ);
    frame.add(
      plateZ < chainZ ? 'alloy' : 'black',
      cage,
      plateZ < chainZ ? (classic ? undefined : srgb(0x2a2c31)) : undefined,
    );
  }
  // The derailleur's hanger, bolted to the right dropout, down behind the
  // axle to the B-knuckle; the parallelogram from it, slanting down and
  // forward to the P-knuckle the cage pivots on, as on the reference
  // Dura-Ace: dark body, its links' outer plate in alloy
  const rdDark = classic ? undefined : srgb(0x2a2c31);
  // The right dropout's outer face
  const dropZ = -(lay.rearSpacing + 0.003);
  const bKnuckle = rearAxle.clone().add(v3(-0.012, -0.03, dropZ - 0.009));
  frame.add(
    'black',
    rod(
      bKnuckle.clone().setZ(dropZ - 0.004),
      bKnuckle.clone().setZ(dropZ - 0.02),
      0.009,
      16,
    ),
  );
  const pKnuckle = upper.clone().add(v3(-0.016, 0.016, -0.019));
  for (const [dz, material] of [
    [-0.0005, 'black'],
    [-0.0095, 'alloy'],
  ] as const) {
    const a = bKnuckle.clone().setZ(dropZ - 0.012 + dz);
    const b = pKnuckle.clone().setZ(pKnuckle.z + dz * 0.6);
    frame.add(
      material,
      sweep([a, b], (t) => rounded(0.007, lerp(0.022, 0.017, t), 0.004, 3), {
        caps: true,
        lateral: v3(0, 0, 1),
      }),
      material === 'alloy' ? rdDark : undefined,
    );
  }
  frame.add(
    'black',
    rod(
      pKnuckle.clone().setZ(pKnuckle.z + 0.002),
      pKnuckle.clone().setZ(chainZ - 0.008),
      0.0085,
      16,
    ),
  );
  // The cable's housing into the B-knuckle, from the frame
  {
    const into = rearAxle
      .clone()
      .add(v3(0.07, 0.0, 0))
      .setZ(
        -lerp(lay.rearSpacing - 0.005, lay.tyreWidth / 2 + 0.017, 0.07 / 0.224),
      );
    const near = bKnuckle.clone().add(v3(0.03, 0.006, -0.003));
    frame.add(
      'black',
      sweep(
        [bKnuckle.clone().add(v3(0.004, 0.006, -0.008)), near, into],
        () => circle(0.0024, 8),
        { caps: true },
      ),
    );
    // Into the chainstay's port, inside the stay
    port(lerpV(near, into, 0.7), lerpV(near, into, 0.9));
  }
  // Front derailleur: a cage over the big ring, clamped to the seat tube
  const bigPitch = bigRing.pitch;
  for (const z of [-0.0525, -0.0375])
    frame.add(
      'alloy',
      sweep(
        arc(bb, bigPitch + 0.012, deg(108), deg(142), 6, z),
        () => rounded(0.0016, 0.02, 0.0007, 2),
        { caps: true },
      ),
      classic ? undefined : srgb(0x2a2c31),
    );
  // The cage's plates held together: a bridge across at its tail and
  // another at its nose, under the body
  for (const angle of [deg(110), deg(140)]) {
    const r = bigPitch + 0.02;
    const at = v3(bb.x + Math.cos(angle) * r, bb.y + Math.sin(angle) * r);
    frame.add(
      'alloy',
      rod(at.clone().setZ(-0.0535), at.clone().setZ(-0.0365), 0.0032, 8),
      classic ? undefined : srgb(0x2a2c31),
    );
  }
  // Its body, on a tab brazed to the seat tube, reaching over to the cage
  const fdTab = bb.clone().addScaledVector(lay.seatDir, bigPitch + 0.03);
  frame.add(
    'paint',
    box(0.022, 0.03, 0.008, 0.003)
      .rotateZ(Math.atan2(lay.seatDir.y, lay.seatDir.x))
      .translate(fdTab.x, fdTab.y, -0.012),
    paint,
  );
  const fdAt = bb
    .clone()
    .add(
      v3(
        Math.cos(deg(113)) * (bigPitch + 0.017),
        Math.sin(deg(113)) * (bigPitch + 0.017),
      ),
    );
  frame.add(
    'black',
    sweep(
      [
        fdTab.clone().setZ(-0.015),
        fdAt.clone().setZ(-0.03),
        fdAt.clone().setZ(-0.05),
      ],
      (t) => rounded(0.022, lerp(0.026, 0.02, t), 0.006, 3),
      { caps: true, lateral: v3(1, 0, 0) },
    ),
  );
  // The chain: round the big ring's front, back along the top to the
  // 17-tooth sprocket, down round the jockeys in an S, forward underneath
  const cog = 0.0127 / (2 * Math.sin(Math.PI / 17));
  const jockey = 0.0127 / (2 * Math.sin(Math.PI / 11));
  const loop = [
    ...arc(bb, bigPitch, deg(-90), deg(90), 18, chainZ),
    ...arc(rearAxle, cog, deg(90), deg(270), 10, chainZ),
    ...arc(upper, jockey, deg(80), deg(-80), 5, chainZ),
    ...arc(lower, jockey, deg(100), deg(270), 6, chainZ),
  ];
  const chainCurve = new THREE.CatmullRomCurve3(
    loop.map((p) => p.setZ(chainZ)),
    true,
    'centripetal',
  );
  const links = Math.round(chainCurve.getLength() / 0.0127);
  const plates: THREE.BufferGeometry[] = [];
  for (let i = 0; i < links; i += 1) {
    const t = i / links;
    const p = chainCurve.getPointAt(t);
    const tangent = chainCurve.getTangentAt(t);
    const angle = Math.atan2(tangent.y, tangent.x);
    const outer = i % 2 === 0;
    for (const side of [1, -1]) {
      const plate = chip(0.0165, outer ? 0.0072 : 0.0068, 0.0008);
      plate
        .rotateZ(angle)
        .translate(p.x, p.y, chainZ + side * (outer ? 0.0048 : 0.0036));
      plates.push(plate);
    }
    const pin = rod(
      v3(p.x, p.y, chainZ - 0.0045),
      v3(p.x, p.y, chainZ + 0.0045),
      0.0032,
      8,
    );
    plates.push(pin);
  }
  frame.add(
    'steel',
    mergeGeometries(plates.map((g) => prepare(g)))!,
    srgb(0x5d6066),
  );

  // ---- Bottle and cage on the down tube
  {
    const t = 0.45;
    const along = downTop.clone().sub(bb).normalize();
    const into = v3(-along.y, along.x);
    const centre = lerpV(bb, downTop, t).addScaledVector(
      into,
      (aero ? 0.031 : 0.025) + 0.04,
    );
    const q = new THREE.Quaternion().setFromUnitVectors(v3(0, 0, 1), along);
    const body: [number, number][] = [
      [0.0, -0.1],
      [0.033, -0.1],
      [0.037, -0.094],
      [0.037, -0.03],
      [0.033, -0.01],
      [0.037, 0.01],
      [0.037, 0.06],
      [0.03, 0.075],
      [0.0, 0.075],
    ];
    const bottle = revolve(body, {
      segments: 40,
      colour: (v) => (v > 0.45 && v < 0.55 ? accent : srgb(0xf2f1ec)),
    });
    bottle.applyQuaternion(q).translate(centre.x, centre.y, 0);
    frame.add('bottle', bottle);
    const cap = revolve(
      [
        [0.0, 0.075],
        [0.021, 0.075],
        [0.021, 0.1],
        [0.008, 0.103],
        [0.005, 0.115],
        [0.0, 0.115],
      ],
      { segments: 24 },
    );
    cap.applyQuaternion(q).translate(centre.x, centre.y, 0);
    frame.add('bottle', cap, srgb(0x1d1e22));
    // The cage: two hoops round the bottle, open on the side it slides in
    // from, joined by a spine bolted to the down tube's two bosses
    const toTube = into.clone().negate();
    const hoop = (s: number) => {
      const from = deg(-150);
      const to = deg(150);
      // Hoop points around the bottle's axis, in the bike's frame
      const points = Array.from({ length: 15 }, (_, i) => {
        const a = from + ((to - from) * i) / 14;
        // Angle 0 faces the tube
        return centre
          .clone()
          .addScaledVector(toTube, Math.cos(a) * 0.0395)
          .add(v3(0, 0, Math.sin(a) * 0.0395))
          .addScaledVector(along, s);
      });
      frame.add(
        'black',
        sweep(points, () => circle(0.0024, 6), { caps: true }),
      );
    };
    hoop(-0.06);
    hoop(0.03);
    // The spine against the tube, from the lower hoop to the upper one
    const spineAt = (s: number) =>
      centre.clone().addScaledVector(toTube, 0.041).addScaledVector(along, s);
    frame.add(
      'black',
      sweep(
        [spineAt(-0.066), spineAt(-0.02), spineAt(0.036)],
        () => rounded(0.012, 0.004, 0.0015, 2),
        { caps: true, lateral: v3(0, 0, 1) },
      ),
    );
    // The bosses' bolts, 64 mm apart, into the tube
    for (const s of [-0.046, 0.018]) {
      const head = spineAt(s).addScaledVector(toTube, -0.003);
      frame.add(
        'steel',
        rod(head, head.clone().addScaledVector(toTube, 0.009), 0.0034, 6),
        srgb(0x9a9da3),
      );
    }
  }

  // ---- Assemble
  const object = new THREE.Group();
  object.name = 'bike';
  object.add(frame.build(mats, 'frame'));
  const crankGroup = crank.build(mats, 'cranks');
  crankGroup.position.copy(bb);
  object.add(crankGroup);
  const pedals = [1, -1].map((side) => {
    const parts = new Parts();
    // A clipless pedal: a broad platform tapering to the front, a cleat
    // bed, the spindle back to the crank
    const shape = new THREE.Shape();
    shape.moveTo(-0.032, -0.03);
    shape.quadraticCurveTo(-0.04, 0, -0.032, 0.03);
    shape.lineTo(0.03, 0.022);
    shape.quadraticCurveTo(0.05, 0, 0.03, -0.022);
    shape.closePath();
    const platform = new THREE.ExtrudeGeometry(shape, {
      depth: 0.012,
      bevelEnabled: true,
      bevelThickness: 0.003,
      bevelSize: 0.003,
      bevelSegments: 2,
      curveSegments: 8,
    });
    platform.rotateX(-Math.PI / 2).translate(0, -0.006, 0);
    parts.add('black', platform);
    parts.add(
      'steel',
      box(0.03, 0.004, 0.04, 0.002).translate(-0.005, 0.0095, 0),
      srgb(0xb9bcc2),
    );
    parts.add(
      'steel',
      rod(v3(0, 0, -side * 0.035), v3(0, 0, 0.012 * side), 0.0055, 12),
      srgb(0x8e9197),
    );
    const group = parts.build(mats, side > 0 ? 'pedal-left' : 'pedal-right');
    object.add(group);
    return group;
  });
  const pedalOffset = 0.1;
  const wheels = [true, false].map((front) => {
    const group = wheel({ front, spec, lay, disc }).build(
      mats,
      front ? 'front-wheel' : 'rear-wheel',
    );
    group.position.copy(front ? frontAxle : rearAxle);
    object.add(group);
    return group;
  });

  const setCrank = (angle: number) => {
    crankGroup.rotation.z = -angle;
    // Pedals stay level on their spindles
    const dx = Math.cos(angle) * lay.crank;
    const dy = -Math.sin(angle) * lay.crank;
    pedals[1].position.set(bb.x + dx, bb.y + dy, -pedalOffset);
    pedals[0].position.set(bb.x - dx, bb.y - dy, pedalOffset);
  };
  setCrank(0);
  const setWheels = (angle: number) => {
    for (const w of wheels) w.rotation.z = -angle;
  };

  const fit: BikeFit = {
    saddle: saddle.clone().add(v3(-0.03, 0)),
    hoods: [hoods[0], hoods[1]],
    drops: [drops[0], drops[1]],
    bottomBracket: bb.clone(),
    crankLength: lay.crank,
    pedalOffset,
    wheelRadius: lay.wheelRadius,
  };
  return {
    object,
    fit,
    setCrank,
    setWheels,
    dispose() {
      object.traverse((child) => {
        if (child instanceof THREE.Mesh) child.geometry.dispose();
      });
      for (const material of Object.values(mats)) material.dispose();
    },
  };
}
