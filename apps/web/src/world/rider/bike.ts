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
      ],
      { segments: 40 },
    ),
  );
  // Thru-axle ends, or a quick release lever on the classic
  parts.add(
    'black',
    rod(v3(0, 0, spacing), v3(0, 0, spacing + 0.01), 0.008, 16),
  );
  parts.add(
    'black',
    rod(v3(0, 0, -spacing), v3(0, 0, -spacing - 0.006), 0.008, 16),
  );
  if (spec.frame === 'classic' || spec.frame === 'climber')
    parts.add(
      'alloy',
      rod(
        v3(0.004, 0, spacing + 0.01),
        v3(0.05, -0.01, spacing + 0.016),
        0.004,
        8,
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
    rotor.translate(0, 0, 0.044);
    parts.add('steel', rotor, srgb(0xb9bcc2));
    for (let k = 0; k < 6; k += 1) {
      const a = (k / 6) * Math.PI * 2;
      const r1 = front ? 0.066 : 0.056;
      parts.add(
        'steel',
        rod(
          v3(Math.cos(a) * 0.02, Math.sin(a) * 0.02, 0.045),
          v3(Math.cos(a + 0.25) * r1, Math.sin(a + 0.25) * r1, 0.045),
          0.003,
          6,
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
      }),
    );
  };
  const lerpV = (a: THREE.Vector3, b: THREE.Vector3, t: number) =>
    a.clone().lerp(b, t);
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
  // Stays, each side: chainstays from the shell, seat stays from the seat
  // tube (dropped on the aero frame), meeting at the dropouts
  const stayTop = aero
    ? lerpV(bb, seatTop, 0.72)
    : seatTop.clone().addScaledVector(lay.seatDir, -0.03);
  for (const side of [1, -1]) {
    const dropout = v3(
      rearAxle.x,
      rearAxle.y,
      side * (lay.rearSpacing + 0.002),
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
    // The dropout itself
    const plate = box(0.04, 0.03, 0.006, 0.01);
    plate.translate(
      rearAxle.x + 0.004,
      rearAxle.y + 0.006,
      side * (lay.rearSpacing + 0.002),
    );
    frame.add('paint', plate, paint);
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
  frame.add(
    'paint',
    sweep(
      [
        v3(crownCentre.x, crownCentre.y, -legs - 0.012),
        v3(crownCentre.x, crownCentre.y, legs + 0.012),
      ],
      (t) =>
        aero
          ? kamm(0.06, 0.03, 1)
          : ellipse(0.042, 0.026, 22).map(
              ([a, b]) =>
                [a, b * (1 + 0.2 * Math.sin(t * Math.PI))] as [number, number],
            ),
      { lateral: v3(1, 0, 0), caps: true, colour: () => paint },
    ),
  );
  for (const side of [1, -1]) {
    const top = v3(crownCentre.x, crownCentre.y - 0.01, side * legs);
    const end = v3(frontAxle.x, frontAxle.y + 0.004, side * 0.05);
    const mid = lerpV(top, end, 0.5).addScaledVector(
      v3(Math.sin(deg(73)), Math.cos(deg(73))),
      classic ? 0.012 : 0.004,
    );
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
  } else
    frame.add(
      cockpit,
      sweep(
        [stemFrom.clone().addScaledVector(steer, -0.004), lay.barClamp],
        (t) =>
          aero
            ? kamm(0.034, lerp(0.05, 0.034, t), 1)
            : rounded(0.034, lerp(0.04, 0.034, t), 0.009),
        { caps: true },
      ),
      cockpitColour,
    );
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
    // Tape from the drop's end over the bend to the tops (not the clamp)
    const taped = path.slice(2);
    frame.add(
      'tape',
      sweep(taped, () => circle(0.0145, 20), { caps: false }),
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
    // The hood: lever body on the bar's forward bend, a peak, the blade
    const c = lay.barClamp;
    const w = lay.barWidth / 2;
    const hoodFrom = v3(c.x + 0.045, c.y + 0.004, side * w);
    const hoodPeak = v3(c.x + 0.112, c.y + 0.03, side * w);
    frame.add(
      'black',
      sweep(
        [hoodFrom, v3(c.x + 0.08, c.y + 0.02, side * w), hoodPeak],
        (t) =>
          rounded(
            0.027,
            lerp(0.03, 0.022, t) + 0.012 * Math.sin(t * Math.PI),
            0.01,
            4,
          ),
        { caps: true },
      ),
    );
    frame.add(
      'black',
      rod(hoodPeak, hoodPeak.clone().add(v3(0.006, 0.012)), 0.007, 12),
    );
    frame.add(
      'alloy',
      sweep(
        [
          v3(c.x + 0.1, c.y + 0.0, side * w),
          v3(c.x + 0.112, c.y - 0.045, side * w),
          v3(c.x + 0.098, c.y - 0.1, side * (w + lay.flare * 0.6)),
        ],
        (t) => rounded(0.011, lerp(0.02, 0.014, t), 0.005, 3),
        { caps: true },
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
  frame.add(
    'black',
    box(0.05, 0.016, 0.03, 0.006).translate(postTop.x, postTop.y + 0.005, 0),
  );
  // The shell: wide at the back, a long narrow nose, a dome on top
  const saddleAt = (t: number) => {
    const x = saddle.x - 0.1 + t * 0.27;
    const lift = 0.004 * (1 - t) - 0.006 * smooth(0.7, 1, t);
    return v3(x, saddle.y - 0.014 + lift);
  };
  const saddleWidth = (t: number) =>
    t < 0.35
      ? lerp(0.13, 0.142, smooth(0, 0.35, t))
      : lerp(0.142, 0.034, smooth(0.35, 0.92, t));
  frame.add(
    'saddle',
    sweep(
      Array.from({ length: 12 }, (_, i) => saddleAt(i / 11)),
      (t) => {
        const w = saddleWidth(t) * (t < 0.02 ? 0.92 : 1);
        const h = lerp(0.03, 0.022, t);
        return Array.from({ length: 24 }, (_, k) => {
          const a = (k / 24) * Math.PI * 2;
          const c = Math.cos(a);
          const s = Math.sin(a);
          // Flat on top, rounded down at the sides, open below
          return [
            Math.sign(c) * Math.abs(c) ** 0.55 * (w / 2),
            (Math.sign(s) * Math.abs(s) ** (s > 0 ? 0.45 : 0.9) * h) / 2,
          ] as [number, number];
        });
      },
      { caps: true },
    ),
  );
  for (const side of [1, -1]) {
    const rail = [
      v3(saddle.x - 0.08, saddle.y - 0.024, side * 0.035),
      v3(saddle.x - 0.03, saddle.y - 0.05, side * 0.021),
      v3(saddle.x + 0.06, saddle.y - 0.05, side * 0.021),
      v3(saddle.x + 0.13, saddle.y - 0.026, side * 0.012),
    ];
    frame.add(
      'alloy',
      sweep(rail, () => circle(0.0035, 8), { caps: true }),
    );
  }

  // ---- Brakes
  const brakeColour = classic ? undefined : srgb(0x1d1e22);
  if (disc) {
    const caliper = (axle: THREE.Vector3, angle: number, radius: number) => {
      const body = box(0.058, 0.03, 0.026, 0.008);
      body.rotateZ(angle + Math.PI / 2);
      body.translate(
        axle.x + Math.cos(angle) * radius,
        axle.y + Math.sin(angle) * radius,
        0.052,
      );
      frame.add('black', body);
    };
    caliper(frontAxle, deg(118), 0.072);
    caliper(rearAxle, deg(28), 0.064);
  } else {
    const caliper = (axle: THREE.Vector3, toward: THREE.Vector3) => {
      const dir = toward.clone().sub(axle).normalize();
      const centre = axle.clone().addScaledVector(dir, lay.wheelRadius + 0.012);
      const arms: THREE.BufferGeometry[] = [];
      for (const side of [1, -1]) {
        const pad = axle.clone().addScaledVector(dir, BEAD_SEAT - 0.006);
        pad.z = side * (lay.rimHalf + 0.006);
        const out = centre.clone();
        out.z = side * (lay.tyreWidth / 2 + 0.008);
        arms.push(
          sweep(
            [
              v3(centre.x, centre.y, side * 0.006),
              out,
              pad.clone().addScaledVector(dir, 0.015),
            ],
            () => rounded(0.008, 0.016, 0.003, 3),
            { caps: true, lateral: dir },
          ),
        );
        const block = box(0.034, 0.01, 0.008, 0.003);
        block.rotateZ(Math.atan2(dir.y, dir.x) + Math.PI / 2);
        block.translate(pad.x, pad.y, pad.z);
        frame.add('black', block);
      }
      for (const arm of arms) frame.add('alloy', arm, brakeColour);
      frame.add(
        'alloy',
        rod(centre.clone().setZ(-0.01), centre.clone().setZ(0.01), 0.008, 12),
        brakeColour,
      );
    };
    caliper(frontAxle, crownCentre);
    caliper(rearAxle, stayTop);
    // The bridge between the seat stays the rear brake hangs from
    const bridge = rearAxle
      .clone()
      .addScaledVector(
        stayTop.clone().sub(rearAxle).normalize(),
        lay.wheelRadius + 0.03,
      );
    frame.add(
      'paint',
      rod(
        bridge.clone().setZ(-lay.tyreWidth / 2 - 0.02),
        bridge.clone().setZ(lay.tyreWidth / 2 + 0.02),
        0.006,
        12,
      ),
      paint,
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
  // The spider: four arms out to the rings' bolts
  for (let k = 0; k < 4; k += 1) {
    const a = deg(45) + (k / 4) * Math.PI * 2;
    crank.add(
      'alloy',
      box(0.064, 0.016, 0.006, 0.004)
        .translate(0.03, 0, 0)
        .rotateZ(a)
        .translate(0, 0, -0.049),
      aero ? srgb(0x1b1c20) : undefined,
    );
  }
  const armSection = (t: number) =>
    rounded(0.013, lerp(0.034, 0.022, t), 0.006, 4);
  // Right arm forward along +x at angle 0, the left opposite
  crank.add(
    'alloy',
    sweep([v3(0, 0, -0.058), v3(lay.crank, 0, -0.06)], armSection, {
      caps: true,
      lateral: v3(0, 0, 1),
    }),
    aero ? srgb(0x1b1c20) : undefined,
  );
  crank.add(
    'alloy',
    sweep([v3(0, 0, 0.058), v3(-lay.crank, 0, 0.06)], armSection, {
      caps: true,
      lateral: v3(0, 0, 1),
    }),
    aero ? srgb(0x1b1c20) : undefined,
  );
  crank.add(
    'alloy',
    rod(v3(0, 0, -0.062), v3(0, 0, 0.062), 0.012, 20),
    aero ? srgb(0x1b1c20) : undefined,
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
  frame.add(
    'black',
    sweep(
      [
        rearAxle.clone().add(v3(0.006, -0.018, -0.074)),
        rearAxle.clone().add(v3(-0.03, -0.045, -0.072)),
        upper.clone().add(v3(-0.004, 0.02, -0.026)),
      ],
      () => rounded(0.016, 0.024, 0.006, 3),
      { caps: true, lateral: v3(0, 0, 1) },
    ),
  );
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
  const fdAt = bb
    .clone()
    .add(
      v3(
        Math.cos(deg(125)) * (bigPitch + 0.03),
        Math.sin(deg(125)) * (bigPitch + 0.03),
      ),
    );
  frame.add(
    'black',
    box(0.022, 0.03, 0.03, 0.006).translate(fdAt.x, fdAt.y, -0.03),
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
    for (const s of [-0.06, 0.03]) {
      const ring = new THREE.TorusGeometry(0.0395, 0.0024, 6, 28, deg(290));
      ring.rotateZ(deg(-145));
      ring.translate(0, 0, s);
      ring.applyQuaternion(q).translate(centre.x, centre.y, 0);
      frame.add('black', ring);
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
