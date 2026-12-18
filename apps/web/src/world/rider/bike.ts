import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import {
  type Budgeted,
  type Detail,
  TOLERANCE,
  budgetOf,
  reduce,
} from './detail';
import { BAR_RADIUS, HOOD_RADIUS } from './extremities';
import { meshField } from './mesher';
import {
  type StoredGeometry,
  modelCache,
  restoreGeometry,
  storeGeometry,
} from './model-cache';
import { Sculpture, type Step } from './sdf';
import { type Solid, disc as discSolid, solid } from './solid';
import type { BikeFit, BikeModel, BikeSpec, Grip } from './spec';
import {
  type Section,
  builtWithin,
  circle,
  ellipse,
  kamm,
  prepare,
  revolve,
  rounded,
  sidesFor,
  sweep,
  withTolerance,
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
  | 'bottle'
  | 'lamp';

/** The materials that differ only by a colour, a roughness and a metalness */
const PLAIN: Material[] = ['alloy', 'black', 'steel', 'saddle', 'bottle'];
/** What a lamp's lens or a screen gives off, of its own colour */
const GLOW = 2.4;

/**
 * One material for all the plain ones: the colour in the vertices, the
 * roughness, the metalness and the glow in their `finish`. A bike seen
 * from the road is then 13 draws, not 24. The lamps (the rear light's
 * lens, the computer's screen) are always drawn with it: they are what
 * glows
 */
function hardwareMaterial() {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec3 finish;\nvarying vec3 vFinish;',
      )
      .replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\nvFinish = finish;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFinish;')
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
roughnessFactor = vFinish.x;
metalnessFactor = vFinish.y;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * vFinish.z;`,
      );
  };
  material.customProgramCacheKey = () => 'bike-hardware';
  return material;
}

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

  build(
    materials: Record<Material, THREE.Material>,
    name: string,
    /** Each material's merged parts reduced for the detail drawn */
    shrink: (
      material: Material,
      g: THREE.BufferGeometry,
    ) => THREE.BufferGeometry = (_m, g) => g,
    /** The one material the lamps are drawn with */
    hardware: THREE.Material,
    /** The plain ones too, seen from the road */
    merged = false,
  ) {
    const group = new THREE.Group();
    group.name = name;
    const add = (
      geometry: THREE.BufferGeometry,
      material: THREE.Material,
      as: string,
    ) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `${name}:${as}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    };
    // Seen from the road, the plain materials (metal, plastic, leather)
    // are drawn as one: each part's colour and finish go into its vertices
    const plain: THREE.BufferGeometry[] = [];
    for (const [material, list] of this.lists) {
      const geometry = shrink(material, mergeGeometries(list)!);
      const lamp = material === 'lamp';
      if (!lamp && !(merged && PLAIN.includes(material))) {
        add(geometry, materials[material], material);
        continue;
      }
      const { color, roughness, metalness } = materials[
        material
      ] as THREE.MeshPhysicalMaterial;
      const colours = geometry.getAttribute('color');
      const finish = new Float32Array(colours.count * 3);
      for (let v = 0; v < colours.count; v += 1) {
        colours.setXYZ(
          v,
          colours.getX(v) * color.r,
          colours.getY(v) * color.g,
          colours.getZ(v) * color.b,
        );
        finish.set([roughness, metalness, lamp ? GLOW : 0], v * 3);
      }
      geometry.setAttribute('finish', new THREE.BufferAttribute(finish, 3));
      plain.push(geometry);
    }
    if (plain.length) add(mergeGeometries(plain)!, hardware, 'hardware');
    return group;
  }
}

/**
 * The ellipse a section fits in, grown by `grow` m: the shape the moulded
 * tubes are measured as (see solid.ts), for what is laid over them
 */
function fittedEllipse(section: Section, grow: number): Section {
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, y] of section) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const [rx, ry] = [(x1 - x0) / 2 + grow, (y1 - y0) / 2 + grow];
  return Array.from({ length: 28 }, (_, i) => {
    const a = (i / 28) * Math.PI * 2;
    return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry];
  });
}

/**
 * Solids moulded together into one piece (see solid.ts), each blended into
 * what is already there over its own fillet, and painted afterwards point
 * by point by the solid it belongs to and where along it the point lies
 */
class Moulded {
  private readonly steps: Step[] = [];
  private readonly parts: {
    solid: Solid;
    colour: (t: number) => THREE.Color;
  }[] = [];

  add(shape: Solid, colour: (t: number) => THREE.Color, fillet: number) {
    this.steps.push({ shape, k: fillet, tag: this.parts.length });
    this.parts.push({ solid: shape, colour });
  }

  /** The piece's surface, `cell` m fine, with its paint as vertex colours */
  mesh(cell: number) {
    const sculpture = new Sculpture(this.steps);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const { solid: s } of this.parts)
      for (let i = 0; i < 3; i += 1) {
        // A fillet's reach beyond them
        min[i] = Math.min(min[i], s.bounds.min[i] - 0.01);
        max[i] = Math.max(max[i], s.bounds.max[i] + 0.01);
      }
    const geometry = meshField(sculpture, {
      min: [min[0], min[1], min[2]],
      max: [max[0], max[1], max[2]],
      cell,
      relax: 1,
    });
    const position = geometry.getAttribute('position');
    const colours = new Float32Array(position.count * 3);
    for (let v = 0; v < position.count; v += 1) {
      const [x, y, z] = [position.getX(v), position.getY(v), position.getZ(v)];
      const part = this.parts[sculpture.tag(x, y, z)];
      const c = part.colour(part.solid.locate(x, y, z));
      colours.set([c.r, c.g, c.b], v * 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    return geometry;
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

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** A sprocket or chainring: a toothed ring, `thickness` thick, centred on z = 0 */
function sprocket(teeth: number, thickness: number, inner: number) {
  const pitch = 0.0127 / (2 * Math.sin(Math.PI / teeth));
  const root = pitch - 0.0042;
  const tip = pitch + 0.0034;
  // Built light: a tooth is a point, then (from further off) a notch
  const within = builtWithin();
  const per = within >= 0.001 ? 2 : within > 0 ? 4 : 8;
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
  // No bevel: at a third of a millimetre it never showed, and it tripled
  // the teeth's sides
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
    curveSegments: sidesFor(inner, 32, 8),
  });
  g.translate(0, 0, -thickness / 2);
  return { geometry: g, pitch };
}

/** A rounded box, centred */
function box(w: number, h: number, d: number, radius: number) {
  const within = builtWithin();
  // A corner rounder than can be seen: a plain box
  if (within > 0 && radius < within * 2) return new THREE.BoxGeometry(w, h, d);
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
    bevelSegments: within > 0 ? 1 : 2,
    curveSegments: within > 0 ? 1 : 3,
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
    sidesFor(radius, sides),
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
  vec3 bumped = abs(det) * normal - grad;
  if (dot(bumped, bumped) > 1e-16) normal = normalize(bumped);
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
    lamp: physical({ roughness: 0.22 }),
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
        // Only where the paint does change: each break doubles a ring
        breaks: [
          ...(brakeTrack ? [0.01, 0.11, 0.89, 0.99] : []),
          ...(depth >= 0.045 ? [0.254, 0.266, 0.734, 0.746] : []),
        ],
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
  const tol = builtWithin();
  // From the road the knobs are a texture (see the rubber's shader)
  if (spec.tyre === 'gravel' && tol < 0.001) {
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
    const n = tol > 0 ? 66 : 132;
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
      // Built light: a blade is a flat diamond, a wire three sides, a
      // little wider than true so it does not flicker a pixel wide
      const spoke =
        tol > 0
          ? new THREE.CylinderGeometry(1, 1, length, bladed ? 4 : 3, 1, true)
              .scale(bladed ? 0.002 : 0.0012, 1, bladed ? 0.0008 : 0.0012)
              .translate(0, length / 2, 0)
          : bladed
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
    // Cooling holes round the braking band: too small to see from the road
    for (let k = 0; k < (tol >= 0.001 ? 0 : 18); k += 1) {
      const a = (k / 18) * Math.PI * 2;
      const r = front ? 0.072 : 0.062;
      // Octagons: at 5.6 mm across they read round, and as arcs they
      // were most of the wheel's triangles
      const hole = new THREE.Path();
      for (let n = 0; n < 8; n += 1) {
        const t = -(n / 8) * Math.PI * 2;
        const x = Math.cos(a) * r + Math.cos(t) * 0.0028;
        const y = Math.sin(a) * r + Math.sin(t) * 0.0028;
        if (n === 0) hole.moveTo(x, y);
        else hole.lineTo(x, y);
      }
      hole.closePath();
      shape.holes.push(hole);
    }
    const rotor = new THREE.ExtrudeGeometry(shape, {
      depth: 0.0018,
      bevelEnabled: false,
      curveSegments: sidesFor(0.07, 32, 8),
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
    if (tol >= 0.001) {
      // From the road: a stepped cone, every other sprocket a step
      const steps = teeth.filter((_, k) => k % 2 === 0);
      const profile: [number, number][] = [[0.017, -0.0645]];
      steps.forEach((t, i) => {
        const r = 0.0127 / (2 * Math.sin(Math.PI / t)) + 0.002;
        const z = -0.0645 + i * 0.0074;
        profile.push([r, z], [r, z + 0.0074]);
      });
      profile.push([0.017, -0.0645 + steps.length * 0.0074]);
      parts.add('steel', revolve(profile, { segments: 24 }), srgb(0x9a9da3));
    } else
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

/**
 * A built bike as plain data: its pieces' meshes, where they stand and
 * where the rider meets it. What takes time to make (a second and more)
 * and what a worker hands the page, which only has to put materials on it
 */
interface BikeBlueprint {
  groups: {
    name: string;
    position: [number, number, number];
    meshes: { name: string; geometry: StoredGeometry }[];
  }[];
  fit: unknown;
}

/** Vectors as plain arrays, to cross to the page and into the store */
const pack = (value: unknown): unknown =>
  value instanceof THREE.Vector3
    ? { v3: value.toArray() }
    : Array.isArray(value)
      ? value.map(pack)
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.entries(value).map(([key, v]) => [key, pack(v)]),
          )
        : value;

const unpack = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(unpack)
    : value && typeof value === 'object'
      ? 'v3' in value
        ? new THREE.Vector3(...(value.v3 as [number, number, number]))
        : Object.fromEntries(
            Object.entries(value).map(([key, v]) => [key, unpack(v)]),
          )
      : value;

/** Everything that shapes or colours a bike's meshes, in a fixed order */
const blueprintKey = (spec: BikeSpec, detail: Detail) =>
  `bike|${JSON.stringify(
    (Object.keys(spec) as (keyof BikeSpec)[]).sort().map((key) => spec[key]),
  )}|${detail}`;

export function buildBike(spec: BikeSpec, detail: Detail = 'high'): BikeModel {
  return finish(
    spec,
    modelCache.record(blueprintKey(spec, detail), () =>
      withTolerance(TOLERANCE[detail], () => assemble(spec, detail)),
    ),
  );
}

function assemble(spec: BikeSpec, detail: Detail): BikeBlueprint {
  // Close up, built as written (the source) and each piece reduced to its
  // budget (see detail.ts). Further off, the parts are built light
  // instead (see TOLERANCE) and only the moulded frame and fork, sculpted
  // surfaces a reduction keeps well, are reduced
  const light = builtWithin() > 0;
  const budget = (part: Budgeted, g: THREE.BufferGeometry) =>
    light && part !== 'frame' && part !== 'fork'
      ? g
      : reduce(g, budgetOf(part, detail));
  const shrinkParts = (_m: Material, g: THREE.BufferGeometry) =>
    budget('parts', g);
  const lay = layout(spec);
  const mats = materials(spec);
  const hardware = hardwareMaterial();
  const frame = new Parts();
  const crank = new Parts();
  const { frame: style } = spec;
  const aero = style === 'aero';
  const classic = style === 'classic';
  const disc = style === 'aero' || style === 'endurance' || style === 'gravel';
  const paint = srgb(spec.frameColour);
  const accent = srgb(spec.accent);
  const carbon = !classic;

  // ---- The frame and the fork, each moulded as one piece: every tube a
  // solid, blended into the next with a fillet (a carbon frame's moulded
  // junctions, a steel one's brazed ones), so no tube stops on or goes
  // through another. Meshed together; painted after by where each point
  // lies along its tube (the head tube's band, the down tube's stripes,
  // the tips)
  const moulded = carbon ? 0.012 : 0.005;
  const frameBody = new Moulded();
  const forkBody = new Moulded();
  const tube = (
    from: THREE.Vector3,
    to: THREE.Vector3,
    section: (t: number) => Section,
    options: {
      through?: THREE.Vector3[];
      /** Bands of colour, from and to a fraction along */
      bands?: [number, number, THREE.Color][];
      fillet?: number;
      lateral?: THREE.Vector3;
      body?: Moulded;
    } = {},
  ) => {
    const path = [from, ...(options.through ?? []), to];
    (options.body ?? frameBody).add(
      solid(path, section, { lateral: options.lateral }),
      () => paint,
      options.fillet ?? moulded,
    );
    // Bands of another colour: thin sleeves over the moulded tube, their
    // edges crisp where vertex colours on its cells would be ragged
    for (const [a, b, colour] of options.bands ?? []) {
      const curve = new THREE.CatmullRomCurve3(path, false, 'centripetal');
      const count = Math.max(
        2,
        Math.ceil(((b - a) * curve.getLength()) / 0.008) + 1,
      );
      const sub = Array.from({ length: count }, (_, i) =>
        curve.getPointAt(a + ((b - a) * i) / (count - 1)),
      );
      frame.add(
        'paint',
        sweep(
          sub,
          // Built light, the sleeve has few sides and the tube under it
          // is reduced: prouder, so it never dips into the tube
          (t) =>
            fittedEllipse(
              section(a + (b - a) * t),
              0.0004 + builtWithin() * 1.6,
            ),
          {
            caps: true,
            dome: 0,
            lateral: options.lateral,
            rings: count,
            colour: () => colour,
          },
        ),
      );
    }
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

  // Head tube: tapered, a teardrop on the aero frame; an accent band. On
  // the carbon frames it flares at its foot into the bearing's cover over
  // the fork's crown
  tube(
    headTop.clone().addScaledVector(steer, -0.012),
    classic
      ? headBottom.clone().addScaledVector(steer, 0.012)
      : headBottom.clone().addScaledVector(steer, 0.014),
    (t) =>
      aero
        ? kamm(lerp(0.048, 0.056, t), lerp(0.075, 0.076, t), 1)
        : classic
          ? circle(0.0165, 24)
          : circle(lerp(0.024, 0.03, t) + 0.003 * smooth(0.8, 1, t), 24),
    { bands: [[0.2, 0.32, accent]] },
  );
  // The lower headset's cover, between the head tube's foot and the fork's
  // crown: the gap the fork turns in, closed by a dark seal
  {
    const foot = classic
      ? headBottom.clone().addScaledVector(steer, 0.012)
      : headBottom.clone().addScaledVector(steer, 0.014);
    const end = aero
      ? kamm(0.056, 0.076, 1)
      : classic
        ? circle(0.0165, 24)
        : circle(0.033, 24);
    frame.add(
      'black',
      sweep(
        [
          foot.clone().addScaledVector(steer, -0.003),
          foot.clone().addScaledVector(steer, 0.004),
        ],
        () => fittedEllipse(end, 0.0012),
        { caps: true, dome: 0.2 },
      ),
      srgb(0x1b1c20),
    );
  }
  // Down tube: wide, the echo stripes near the bottom bracket
  const downTop = headBottom.clone().addScaledVector(steer, -0.035);
  const stripes = [0.1, 0.13, 0.135, 0.165, 0.17, 0.2, 0.205, 0.235];
  tube(
    bb,
    downTop,
    (t) =>
      aero
        ? kamm(lerp(0.058, 0.05, t), 0.062, -1)
        : classic
          ? circle(0.0145, 22)
          : ellipse(lerp(0.058, 0.046, t), lerp(0.05, 0.044, t), 26),
    {
      bands: [
        ...[0, 1, 2, 3].map((k): [number, number, THREE.Color] => [
          stripes[k * 2],
          stripes[k * 2 + 1],
          ECHO[k],
        ]),
        [0.62, 0.635, accent],
      ],
      fillet: moulded * 1.4,
    },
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
  tube(seatTop.clone().addScaledVector(lay.seatDir, 0.012), topEnd, (t) =>
    aero
      ? ellipse(lerp(0.036, 0.042, t), 0.03, 24)
      : classic
        ? circle(0.0128, 20)
        : ellipse(lerp(0.03, 0.036, t), lerp(0.028, 0.032, t), 24),
  );
  // Bottom bracket shell, across
  tube(
    v3(bb.x, bb.y, -0.044),
    v3(bb.x, bb.y, 0.044),
    () => circle(classic ? 0.019 : 0.024, 28),
    { lateral: v3(1, 0, 0) },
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
    // The dropout: a boss round the axle the stays grow out of
    const dropoutZ = side * (lay.rearSpacing - 0.0035);
    const dropout = v3(rearAxle.x, rearAxle.y, dropoutZ);
    const chainFrom = v3(bb.x - 0.01, bb.y + 0.004, side * 0.03);
    const chainMid = v3(
      lerp(bb.x, rearAxle.x, 0.45),
      lerp(bb.y, rearAxle.y, 0.45) - (style === 'endurance' ? 0.006 : 0),
      side * (lay.tyreWidth / 2 + 0.017),
    );
    tube(
      chainFrom,
      dropout.clone().add(v3(0.004, 0.002)),
      (t) => ellipse(lerp(0.022, 0.011, t), lerp(0.03, 0.015, t), 18),
      { through: [chainMid], fillet: moulded * 0.8 },
    );
    const seatFrom = v3(stayTop.x - 0.006, stayTop.y, side * 0.012);
    const seatMid = v3(
      lerp(stayTop.x, rearAxle.x, 0.5) + (style === 'endurance' ? 0.012 : 0),
      lerp(stayTop.y, rearAxle.y, 0.5),
      side * (lay.tyreWidth / 2 + 0.02),
    );
    tube(
      seatFrom,
      dropout.clone().add(v3(-0.002, 0.006)),
      (t) =>
        aero
          ? kamm(0.014, lerp(0.026, 0.015, t), 1)
          : ellipse(lerp(0.016, 0.011, t), lerp(0.018, 0.012, t), 16),
      {
        through: [seatMid],
        bands: [[0.88, 0.95, accent]],
        fillet: moulded * 0.7,
      },
    );
    frameBody.add(
      discSolid(dropout, 0.0125, 0.0045, 0.0025),
      () => paint,
      0.006,
    );
    // On the drive side the derailleur's hanger, down behind the axle
    if (side < 0)
      tube(
        dropout.clone().add(v3(-0.002, -0.004)),
        dropout.clone().add(v3(-0.012, -0.03)),
        (t) => rounded(0.007, lerp(0.016, 0.012, t), 0.003, 3),
        { fillet: 0.004 },
      );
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
          { caps: true, dome: 0.3, colour: () => accent },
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
  // Fork: a crown under the head tube, two blades raked to the axle, all
  // one moulded piece
  const crownCentre = headBottom.clone().addScaledVector(steer, 0.018);
  const legs = lay.tyreWidth / 2 + 0.014;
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
    tube(
      at(-legs),
      at(legs),
      // A fat rounded section, deep fore and aft, fuller at the middle
      // where it meets the head tube's bottom bearing
      (t) => {
        const centre = Math.sin(Math.PI * t);
        const depth =
          (aero ? 0.07 : classic ? 0.032 : 0.052) * (0.7 + 0.3 * centre);
        const height = (aero ? 0.036 : 0.03) * (0.85 + 0.35 * centre);
        return ellipse(height, depth, 24);
      },
      {
        through: Array.from({ length: 7 }, (_, i) =>
          at(lerp(-legs, legs, (i + 1) / 8)),
        ),
        lateral: lean,
        body: forkBody,
      },
    );
  }
  for (const side of [1, -1]) {
    const top = crownCentre
      .clone()
      .addScaledVector(steer, 0.006)
      .setZ(side * legs);
    const end = v3(frontAxle.x, frontAxle.y + 0.004, side * 0.05);
    const mid = lerpV(top, end, 0.5).addScaledVector(
      v3(Math.sin(deg(73)), Math.cos(deg(73))),
      classic ? 0.012 : 0.004,
    );
    tube(
      top,
      end,
      (t) =>
        aero
          ? kamm(lerp(0.026, 0.016, t), lerp(0.05, 0.026, t), 1)
          : classic
            ? ellipse(lerp(0.02, 0.012, t), lerp(0.028, 0.014, t), 16)
            : kamm(lerp(0.024, 0.015, t), lerp(0.036, 0.02, t), 1),
      {
        through: [mid],
        bands: [[0.84, 0.94, accent]],
        body: forkBody,
        fillet: moulded * 1.2,
      },
    );
    // The fork's end: a boss round the axle the blade grows out of
    forkBody.add(
      discSolid(
        v3(frontAxle.x, frontAxle.y, side * 0.05),
        0.0115,
        0.0045,
        0.0025,
      ),
      () => paint,
      0.006,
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
  const grips: Record<'hoods' | 'tops' | 'drops', Grip[]> = {
    hoods: [],
    tops: [],
    drops: [],
  };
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
    // Where the hands hold, as bars: round the hood's body behind its horn,
    // on the taped tops beside the stem, round the drop's flat
    grips.hoods.push({
      centre: v3(c.x + 0.086, c.y + 0.006, side * w),
      axis: v3(0, 0, 1),
      radius: HOOD_RADIUS,
      back: v3(-0.2, 1, 0).normalize(),
    });
    grips.tops.push({
      centre: v3(c.x + 0.003, c.y, side * 0.135),
      axis: v3(0, 0, 1),
      radius: BAR_RADIUS,
      back: v3(-0.35, 1, 0).normalize(),
    });
    grips.drops.push({
      centre: v3(c.x + 0.005, c.y - 0.1265, side * (w + lay.flare)),
      axis: v3(-1, -0.04, 0).normalize(),
      radius: BAR_RADIUS,
      back: v3(0, 0.6, side * 0.8).normalize(),
    });
    drops.push(v3(c.x - 0.01, c.y - 0.128, side * (w + lay.flare)));
  }

  // The computer, out in front of the bar on its mount: a dark unit, its
  // screen lit
  {
    const c = lay.barClamp;
    const unit = v3(c.x + 0.062, c.y + 0.006);
    frame.add(
      'black',
      sweep(
        [v3(c.x + 0.012, c.y - 0.012), v3(c.x + 0.04, c.y - 0.01), unit],
        () => rounded(0.016, 0.006, 0.002, 2),
        { caps: true },
      ),
    );
    const tilt = -0.14;
    frame.add(
      'black',
      box(0.082, 0.013, 0.05, 0.006)
        .rotateZ(tilt)
        .translate(unit.x, unit.y + 0.008, 0),
    );
    frame.add(
      'lamp',
      box(0.062, 0.003, 0.04, 0.0015)
        .rotateZ(tilt)
        .translate(unit.x - 0.001, unit.y + 0.0152, 0),
      srgb(0x12445a),
    );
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
  // The rear light on the post, under the saddle: what the rider behind
  // sees first. A dark body strapped to the post, its lens glowing red
  {
    const back = v3(-lay.seatDir.y, lay.seatDir.x);
    const at = lerpV(seatTop, postTop, 0.74).addScaledVector(
      back,
      (aero ? 0.026 : 0.0136) + 0.009,
    );
    const turn = Math.atan2(lay.seatDir.y, lay.seatDir.x) - Math.PI / 2;
    const place = (g: THREE.BufferGeometry, out: number) =>
      g.rotateZ(turn).translate(at.x + back.x * out, at.y + back.y * out, 0);
    frame.add('black', place(box(0.018, 0.05, 0.026, 0.006), 0));
    frame.add(
      'lamp',
      place(box(0.006, 0.04, 0.019, 0.003), 0.0085),
      srgb(0xe8100a),
    );
  }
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
  // The shell, after a short-nosed race saddle (245 by 143 mm): seen from
  // above, a near-straight back with rounded corners, the full width held
  // over the sit bones, the sides then curving in (concave) to a short,
  // broad nose rounded at its tip; a relief channel down the middle. Seen
  // from the side, thin, the back kicked up a little, level to the nose
  const LENGTH = 0.245;
  const saddleAt = (t: number) => {
    const x = saddle.x - 0.1 + t * LENGTH;
    const kick = 0.005 * (1 - smooth(0, 0.25, t));
    const tip = -0.003 * smooth(0.8, 1, t);
    return v3(x, saddle.y - 0.013 + kick + tip);
  };
  const saddleWidth = (t: number) => {
    if (t < 0.07)
      return 0.143 * (0.84 + 0.16 * Math.sin((Math.PI / 2) * (t / 0.07)));
    if (t < 0.2) return 0.143;
    if (t < 0.78) {
      const u = (t - 0.2) / 0.58;
      return 0.044 + 0.099 * (1 - u) ** 1.7;
    }
    const nose = lerp(0.044, 0.04, smooth(0.78, 0.94, t));
    if (t < 0.94) return nose;
    return Math.max(
      0.008,
      nose * Math.sqrt(Math.max(0, 1 - ((t - 0.94) / 0.06) ** 2)),
    );
  };
  // The relief channel's depth and half-width along the saddle
  const channel = (t: number) => {
    const s = Math.max(
      0,
      Math.sin(Math.PI * Math.min(1, Math.max(0, (t - 0.28) / 0.46))),
    );
    return { depth: 0.007 * Math.sqrt(s), half: 0.004 + 0.008 * Math.sqrt(s) };
  };
  frame.add(
    'saddle',
    sweep(
      Array.from({ length: 24 }, (_, i) => saddleAt(i / 23)),
      (t) => {
        const w = saddleWidth(t);
        // Rounded off at the nose's tip, in height as in width
        const h =
          lerp(0.024, 0.018, t) *
          (t > 0.94
            ? Math.max(
                0.35,
                Math.sqrt(Math.max(0, 1 - ((t - 0.94) / 0.06) ** 2)),
              )
            : 1);
        // The wings fall away at the sides of the wide back
        const wing = 0.006 * (1 - smooth(0.25, 0.6, t));
        const { depth, half } = channel(t);
        return Array.from({ length: 44 }, (_, k) => {
          const a = (k / 44) * Math.PI * 2;
          const c = Math.cos(a);
          const s = Math.sin(a);
          const x = Math.sign(c) * Math.abs(c) ** 0.4 * (w / 2);
          const fall = wing * Math.abs(c) ** 3;
          if (s <= 0)
            return [x, (-((-s) ** 1.6) * h) / 2 - fall * 0.6] as [
              number,
              number,
            ];
          const groove = depth * Math.exp(-((x / half) ** 4));
          return [x, (s ** 0.35 * h) / 2 - fall - groove] as [number, number];
        });
      },
      { caps: true, dome: 1, rings: 90 },
    ),
  );
  for (const side of [1, -1]) {
    // Each rail's ends go up into the shell's underside, behind and in
    // the nose
    const back = saddleAt(0.1);
    const nose = saddleAt(0.8);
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
    tube(bridge.clone().setZ(-stayZ), bridge.clone().setZ(stayZ), () =>
      circle(0.006, 12),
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
      bevelSegments: builtWithin() > 0 ? 1 : 2,
      curveSegments: builtWithin() > 0 ? 2 : 6,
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
  tube(
    fdTab.clone().addScaledVector(lay.seatDir, -0.013).setZ(-0.012),
    fdTab.clone().addScaledVector(lay.seatDir, 0.013).setZ(-0.012),
    () => rounded(0.008, 0.02, 0.003, 3),
    { fillet: 0.004 },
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
  // Built light: one band round the loop, the links too small to tell
  if (builtWithin() > 0)
    plates.push(
      sweep(
        [...chainCurve.getSpacedPoints(96)],
        () => rounded(0.0096, 0.0068, 0.0012, 1),
        { lateral: v3(0, 0, 1) },
      ),
    );
  else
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

  // The moulded frame and fork, fine enough for the stays' and the
  // blades' fillets
  // Kept on the device once moulded (see model-cache.ts), by what shapes
  // it: a mould is one colour all over, so the same frame in another
  // paint is a copy repainted, not a second of moulding again
  const mouldKey = JSON.stringify([
    spec.frame,
    spec.size,
    spec.tyreWidth,
    detail,
  ]);
  const moulding = (part: 'frame' | 'fork', body: Moulded, cell: number) => {
    // A step towards the blueprint: the page never asks for it
    const g = modelCache
      .geometry(
        `${part}|${mouldKey}`,
        () => budget(part, body.mesh(cell)),
        true,
      )
      .clone();
    const colours = g.getAttribute('color');
    for (let v = 0; v < colours.count; v += 1)
      colours.setXYZ(v, paint.r, paint.g, paint.b);
    return g;
  };
  frame.add('paint', moulding('frame', frameBody, 0.0035));
  frame.add('paint', moulding('fork', forkBody, 0.003));

  // ---- Assemble
  const object = new THREE.Group();
  object.name = 'bike';
  // The moulded frame and fork are reduced on their own: the rest of the
  // paint's parts (the bands, crisp sleeves over the tubes), merged with
  // them, are left as they are
  object.add(
    frame.build(
      mats,
      'frame',
      (m, g) => (m === 'paint' ? g : budget('parts', g)),
      hardware,
      light,
    ),
  );
  const crankGroup = crank.build(mats, 'cranks', shrinkParts, hardware, light);
  crankGroup.position.copy(bb);
  object.add(crankGroup);
  [1, -1].forEach((side) => {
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
      bevelSegments: builtWithin() > 0 ? 1 : 2,
      curveSegments: builtWithin() > 0 ? 3 : 8,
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
    const group = parts.build(
      mats,
      side > 0 ? 'pedal-left' : 'pedal-right',
      undefined,
      hardware,
      light,
    );
    object.add(group);
  });
  const pedalOffset = 0.1;
  [true, false].forEach((front) => {
    const group = wheel({ front, spec, lay, disc }).build(
      mats,
      front ? 'front-wheel' : 'rear-wheel',
      (m, g) => budget(m === 'rubber' ? 'tyre' : 'wheel', g),
      hardware,
      light,
    );
    group.position.copy(front ? frontAxle : rearAxle);
    object.add(group);
  });

  const fit: BikeFit = {
    saddle: saddle.clone().add(v3(-0.03, 0)),
    hoods: [hoods[0], hoods[1]],
    drops: [drops[0], drops[1]],
    grips: {
      hoods: [grips.hoods[0], grips.hoods[1]],
      tops: [grips.tops[0], grips.tops[1]],
      drops: [grips.drops[0], grips.drops[1]],
    },
    bottomBracket: bb.clone(),
    crankLength: lay.crank,
    pedalOffset,
    wheelRadius: lay.wheelRadius,
  };
  // The materials were only there to sort the pieces: the page makes its own
  for (const material of Object.values(mats)) material.dispose();
  hardware.dispose();
  return {
    groups: object.children.map((group) => ({
      name: group.name,
      position: group.position.toArray(),
      meshes: group.children.map((mesh) => ({
        name: mesh.name,
        geometry: storeGeometry((mesh as THREE.Mesh).geometry),
      })),
    })),
    fit: pack(fit),
  };
}

/** A blueprint's bike, in its materials and with its moving parts */
function finish(spec: BikeSpec, blueprint: BikeBlueprint): BikeModel {
  const mats = materials(spec);
  const hardware = hardwareMaterial();
  const fit = unpack(blueprint.fit) as BikeFit;
  const bb = fit.bottomBracket;
  const { pedalOffset } = fit;
  const paint = srgb(spec.frameColour);
  const object = new THREE.Group();
  object.name = 'bike';
  for (const part of blueprint.groups) {
    const group = new THREE.Group();
    group.name = part.name;
    group.position.fromArray(part.position);
    for (const { name, geometry: stored } of part.meshes) {
      // The meshes are the blueprint's own, shared by every bike built
      // from it: the paint's colours, which a repaint changes, are copied
      const geometry = restoreGeometry(stored);
      const as = name.slice(name.lastIndexOf(':') + 1);
      if (as === 'paint' && geometry.getAttribute('color'))
        geometry.setAttribute('color', geometry.getAttribute('color').clone());
      const mesh = new THREE.Mesh(
        geometry,
        as === 'hardware' ? hardware : mats[as as Material],
      );
      mesh.name = name;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    object.add(group);
  }
  const named = (name: string) => object.getObjectByName(name)!;
  const crankGroup = named('cranks');
  const pedals = [named('pedal-left'), named('pedal-right')];
  const wheels = [named('front-wheel'), named('rear-wheel')];
  const setCrank = (angle: number, pitch?: [number, number]) => {
    crankGroup.rotation.z = -angle;
    // Tilted with the rider's feet when there is one, level otherwise
    pedals[0].rotation.z = pitch ? pitch[0] : 0;
    pedals[1].rotation.z = pitch ? pitch[1] : 0;
    // Pedals stay level on their spindles
    const dx = Math.cos(angle) * fit.crankLength;
    const dy = -Math.sin(angle) * fit.crankLength;
    pedals[1].position.set(bb.x + dx, bb.y + dy, -pedalOffset);
    pedals[0].position.set(bb.x - dx, bb.y - dy, pedalOffset);
  };
  setCrank(0);
  const setWheels = (angle: number) => {
    for (const w of wheels) w.rotation.z = -angle;
  };

  // Repainting: every vertex in the frame's colour takes the new one; the
  // accent, the stripes and the parts in other colours stay as they are
  let painted = paint.clone();
  object.userData.paint = spec.frameColour;
  const setFrameColour = (hex: number) => {
    const next = srgb(hex);
    object.traverse((child) => {
      if (!(child instanceof THREE.Mesh) || !child.name.endsWith(':paint'))
        return;
      const colour = child.geometry.getAttribute('color');
      if (!colour) return;
      for (let v = 0; v < colour.count; v += 1)
        if (
          Math.abs(colour.getX(v) - painted.r) < 1e-4 &&
          Math.abs(colour.getY(v) - painted.g) < 1e-4 &&
          Math.abs(colour.getZ(v) - painted.b) < 1e-4
        )
          colour.setXYZ(v, next.r, next.g, next.b);
      colour.needsUpdate = true;
    });
    painted = next;
    object.userData.paint = hex;
  };
  return {
    object,
    fit,
    setCrank,
    setWheels,
    setFrameColour,
    dispose() {
      object.traverse((child) => {
        if (child instanceof THREE.Mesh) child.geometry.dispose();
      });
      for (const material of Object.values(mats)) material.dispose();
      hardware.dispose();
    },
  };
}

/**
 * Another bike like this one, in its own colour, at no cost: the same
 * geometries and materials (a bike takes a second to build), only the
 * painted pieces copied to be repainted. For the other riders on the road.
 * The copy holds nothing of its own but those pieces: disposing of it
 * leaves the source whole, and the source must outlive it
 */
export function cloneBike(source: BikeModel, frameColour: number): BikeModel {
  const object = source.object.clone(true);
  const { fit } = source;
  const named = (name: string) => object.getObjectByName(name)!;
  const crankGroup = named('cranks');
  const pedals = [named('pedal-left'), named('pedal-right')];
  const wheels = [named('front-wheel'), named('rear-wheel')];
  const bb = fit.bottomBracket;
  const owned: THREE.BufferGeometry[] = [];
  // The source's paint, whatever it was repainted to since
  const from = srgb(source.object.userData.paint as number);
  const next = srgb(frameColour);
  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh) || !child.name.endsWith(':paint'))
      return;
    child.geometry = child.geometry.clone();
    owned.push(child.geometry);
    const colour = child.geometry.getAttribute('color');
    if (!colour) return;
    for (let v = 0; v < colour.count; v += 1)
      if (
        Math.abs(colour.getX(v) - from.r) < 1e-4 &&
        Math.abs(colour.getY(v) - from.g) < 1e-4 &&
        Math.abs(colour.getZ(v) - from.b) < 1e-4
      )
        colour.setXYZ(v, next.r, next.g, next.b);
  });
  const setCrank = (angle: number, pitch?: [number, number]) => {
    crankGroup.rotation.z = -angle;
    pedals[0].rotation.z = pitch ? pitch[0] : 0;
    pedals[1].rotation.z = pitch ? pitch[1] : 0;
    const dx = Math.cos(angle) * fit.crankLength;
    const dy = -Math.sin(angle) * fit.crankLength;
    pedals[1].position.set(bb.x + dx, bb.y + dy, -fit.pedalOffset);
    pedals[0].position.set(bb.x - dx, bb.y - dy, fit.pedalOffset);
  };
  return {
    object,
    fit,
    setCrank,
    setWheels: (angle: number) => {
      for (const w of wheels) w.rotation.z = -angle;
    },
    setFrameColour: () => {
      // Not needed for the riders it is made for: they keep their colour
    },
    dispose() {
      for (const geometry of owned) geometry.dispose();
    },
  };
}
