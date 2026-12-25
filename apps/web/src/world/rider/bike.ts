import * as THREE from 'three';
import {
  mergeGeometries,
  toCreasedNormals,
} from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import {
  type Budgeted,
  type Detail,
  TOLERANCE,
  budgetOf,
  reduce,
} from './detail';
import { BAR_RADIUS, HOOD_RADIUS, mirrorZ } from './extremities';
import { wordmark } from './materials';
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
 * z = 0; the rider's right is +z. It is drawn with the drivetrain at -z and
 * mirrored at the end (see assemble), onto the right side. Parts are merged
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

/** The metal and the plastic's own colour, where a part gives none */
const tonesOf = (spec: BikeSpec): Partial<Record<Material, THREE.Color>> => ({
  alloy: srgb(spec.frame === 'classic' ? 0xc9ccd2 : 0x3b3e45),
  black: srgb(0x212227),
});

/** Bolts, bright: too small to be seen from the road, so not built there */
const BOLT = srgb(0xb4b7bd);

/** Geometries sorted by material, merged into one mesh each */
class Parts {
  private readonly lists = new Map<Material, THREE.BufferGeometry[]>();

  constructor(private readonly tones: Partial<Record<Material, THREE.Color>>) {}

  add(
    material: Material,
    geometry: THREE.BufferGeometry,
    colour?: THREE.Color,
  ) {
    if (colour === BOLT && builtWithin() >= 0.0015) return;
    const list = this.lists.get(material) ?? [];
    list.push(prepare(geometry, colour ?? this.tones[material]));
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
  const tip = pitch + 0.0027;
  // Built light: a tooth is a point, then (from further off) a notch
  const within = builtWithin();
  const per = within >= 0.001 ? 2 : within > 0 ? 4 : 8;
  const shape = new THREE.Shape();
  for (let k = 0; k < teeth * per; k += 1) {
    const f = (k % per) / per;
    const a = (k / (teeth * per)) * Math.PI * 2;
    const bump = Math.max(0, Math.cos((f - 0.5) * Math.PI * 1.7)) ** 0.5;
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
    curveSegments: within > 0 ? 1 : 4,
  });
  g.translate(0, 0, -(d - 2 * bevel) / 2);
  // Close up its corners roll over smoothly
  return within > 0 ? g : toCreasedNormals(g, deg(35));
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

/**
 * A turned profile's corners eased by `r` m: a machined edge, that catches
 * the light, where a bare corner would shade as if it were bent
 */
function eased(profile: [number, number][], r: number): [number, number][] {
  if (builtWithin() > r) return profile;
  return profile.flatMap((p, i): [number, number][] => {
    const a = profile[i - 1];
    const b = profile[i + 1];
    if (!a || !b) return [p];
    const toward = (q: [number, number], d: number): [number, number] => {
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const f = Math.min(d, l * 0.45) / l;
      return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
    };
    const [from, to] = [toward(a, r), toward(b, r)];
    const mid: [number, number] = [
      (from[0] + to[0]) / 4 + p[0] / 2,
      (from[1] + to[1]) / 4 + p[1] / 2,
    ];
    // (Twice near each end: the flat beside the corner keeps its shading)
    return [toward(a, r * 1.3), from, mid, to, toward(b, r * 1.3)];
  });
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
  // The name on the rims, twice each side, read from outside
  const depth = RIM_DEPTH[spec.wheels];
  carbon.onBeforeCompile = (shader) => {
    shader.uniforms.uMark = { value: wordmark() };
    shader.uniforms.uRim = {
      value: new THREE.Vector2(
        BEAD_SEAT - depth * 0.55,
        depth >= 0.045 ? depth * 0.42 : 0,
      ),
    };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRim;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvRim = position;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vRim;\nuniform sampler2D uMark;\nuniform vec2 uRim;',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
if (uRim.y > 0.0) {
  float up = (length(vRim.xy) - uRim.x) / uRim.y;
  float turn = mod(atan(vRim.y, vRim.x), PI) - PI * 0.5;
  float along = turn * uRim.x / (uRim.y * 5.82) * (vRim.z > 0.0 ? -1.0 : 1.0);
  float on = step(abs(up), 0.5) * step(abs(along), 0.5);
  float light = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
  // (Its footprint taken from the position, which is smooth: the angle jumps)
  vec2 out_ = normalize(vRim.xy);
  mat2 turned = mat2(-out_.y / 5.82, out_.x, out_.x / 5.82, out_.y);
  float name = textureGrad(
    uMark,
    vec2(along, up) + 0.5,
    turned * dFdx(vRim.xy) / uRim.y,
    turned * dFdy(vRim.xy) / uRim.y
  ).r;
  diffuseColor.rgb = mix(diffuseColor.rgb, light > 0.32 ? vec3(0.02) : vec3(0.62), name * on);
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
  // The pattern melts into its average before it is finer than a pixel
  float fine = clamp(1.6 - length(fwidth(p)) / 0.0008, 0.0, 1.0);
  float across = abs(vBikeUv.y - 0.5);
  // Only on the tread: not on the bead, not on knobs (uv zero there)
  float onTread = step(0.02, vBikeUv.y) * (1.0 - smoothstep(0.24, 0.3, across));
  if (uTread == 1) {
    // File: a fine diamond knurl on the shoulders, the crown smooth
    vec2 d = vec2(p.x + p.y, p.x - p.y) / 0.0022;
    float knurl = min(abs(fract(d.x) - 0.5), abs(fract(d.y) - 0.5));
    return onTread * mix(0.7, smoothstep(0.0, 0.12, knurl), fine * smoothstep(0.035, 0.09, across));
  }
  if (uTread == 2) {
    // Sipes: thin chevrons across the crown
    float chevron = fract((p.x + abs(p.y) * 1.6) / 0.012);
    return onTread * mix(0.8, smoothstep(0.0, 0.12, abs(chevron - 0.5) - 0.06), fine);
  }
  if (uTread == 3) {
    // Between the knobs: a fine texture on the casing
    return onTread * mix(0.8, 0.6 + 0.4 * fract(sin(dot(floor(p / 0.0015), vec2(12.9898, 78.233))) * 43758.5453), fine);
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
  float turn = fract(vBikeUv.x / 0.024 + vBikeUv.y);
  float seam = smoothstep(0.0, 0.1, turn);
  diffuseColor.rgb *= 0.5 + 0.5 * seam;
  // A fine perforation
  vec2 holes = fract(vec2(vBikeUv.x / 0.004, vBikeUv.y * 30.0)) - 0.5;
  float fade = clamp(1.5 - fwidth(vBikeUv.x / 0.004) * 2.0, 0.0, 1.0);
  diffuseColor.rgb *= 1.0 - 0.1 * fade * (1.0 - smoothstep(0.12, 0.2, length(holes)));
}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  // Each turn lies over the one before: a ramp up to its edge, a step down
  float turn = fract(vBikeUv.x / 0.024 + vBikeUv.y);
  float ramp = 0.22 * smoothstep(0.55, 1.0, turn) - 0.7 * (1.0 - smoothstep(0.0, 0.1, turn));
  vec3 dpdx = dFdx(-vViewPosition);
  vec3 dpdy = dFdy(-vViewPosition);
  float dudx = dFdx(vBikeUv.x);
  float dudy = dFdy(vBikeUv.x);
  vec3 along = dpdx * dudx + dpdy * dudy;
  normal = normalize(normal + ramp * along / max(length(along), 1e-6));
}`,
      );
  };
  tape.customProgramCacheKey = () => 'bike-tape';
  const paint = physical({
    roughness: lerp(0.62, 0.22, gloss),
    metalness: 0.05,
    clearcoat: gloss,
    clearcoatRoughness: 0.06,
  });
  // The name along the down tube, read from either side, in what reads on
  // the paint
  const lay = layout(spec);
  const tubeEnd = lay.headBottom.clone().addScaledVector(lay.steer, -0.035);
  paint.onBeforeCompile = (shader) => {
    shader.uniforms.uMark = { value: wordmark() };
    shader.uniforms.uHead = {
      value: new THREE.Vector4(
        lay.headTop.x,
        lay.headTop.y,
        lay.steer.x,
        lay.steer.y,
      ),
    };
    shader.uniforms.uEcho = { value: ECHO };
    shader.uniforms.uTube = {
      value: new THREE.Vector4(lay.bb.x, lay.bb.y, tubeEnd.x, tubeEnd.y),
    };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vFrame;\nvarying float vFlank;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvFrame = position;\nvFlank = normal.z;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uMark;
uniform vec4 uTube;
uniform vec4 uHead;
uniform vec3 uEcho[4];
varying vec3 vFrame;
varying float vFlank;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec2 tube = uTube.zw - uTube.xy;
  float size = length(tube);
  vec2 along = tube / size;
  vec2 from = vFrame.xy - uTube.xy;
  float s = (dot(from, along) - size * 0.42) / 0.23;
  float up = dot(from, vec2(-along.y, along.x)) / 0.0395;
  vec2 at = vec2(vFrame.z > 0.0 ? s : -s, up) + 0.5;
  float name = texture2D(uMark, at).r;
  float on = step(abs(s), 0.5) * step(abs(up), 0.5) * smoothstep(0.35, 0.5, abs(vFlank));
  float light = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
  diffuseColor.rgb = mix(diffuseColor.rgb, light > 0.32 ? vec3(0.012, 0.018, 0.05) : vec3(0.92), name * on);
  // The badge: the four echo stripes, small, at the front of the head tube
  vec2 head = vFrame.xy - uHead.xy;
  float down = (dot(head, uHead.zw) - 0.026) / 0.0062;
  float ahead = dot(head, vec2(-uHead.w, uHead.z));
  if (down > 0.0 && down < 4.0 && ahead > 0.0) {
    float bar = floor(down);
    float half_ = 0.0105 - bar * 0.0018;
    float soft = max(fwidth(vFrame.z), 1e-5);
    float badge = smoothstep(half_ + soft, half_ - soft, abs(vFrame.z)) * step(fract(down), 0.72);
    diffuseColor.rgb = mix(diffuseColor.rgb, uEcho[int(bar)], badge);
  }
}`,
      );
  };
  paint.customProgramCacheKey = () => 'bike-paint';
  return {
    paint,
    carbon,
    alloy: classic
      ? physical({ metalness: 1, roughness: 0.24 })
      : physical({ metalness: 0.6, roughness: 0.3 }),
    black: physical({ roughness: 0.52 }),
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
  // From the road, only what shows of it: neither its bed, under the tyre,
  // nor the crease along its inner edge
  const whole = builtWithin() < 0.001;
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
    // (The lips lean in under the tyre, so none shows through its bead)
    [top, half - 0.0025],
    ...(side as [number, number][]),
    ...(whole ? [[bed - 0.0012, 0] as [number, number]] : []),
    ...right,
    [top, -half + 0.0025],
    ...(whole ? [[BEAD_SEAT + 0.001, 0] as [number, number]] : []),
  ];
}

/** How deep each wheel's rim is, m */
const RIM_DEPTH: Record<BikeSpec['wheels'], number> = {
  shallow: 0.025,
  mid: 0.045,
  deep: 0.06,
  disc: 0.06,
  spoked: 0.02,
};

interface WheelOptions {
  front: boolean;
  spec: BikeSpec;
  lay: Layout;
  disc: boolean;
}

/** A wheel at the origin, its axle along z: rim, tyre, spokes, hub, rotor */
function wheel({ front, spec, lay, disc }: WheelOptions) {
  const parts = new Parts(tonesOf(spec));
  const style = spec.wheels === 'disc' && front ? 'deep' : spec.wheels;
  const depth = RIM_DEPTH[style];
  const half = lay.rimHalf;
  const rim = srgb(spec.rimColour);
  const accent = srgb(spec.accent);
  const brakeTrack = !disc;
  // Bands between the profile's break points: crisp, exactly as wide
  const within = (v: number, from: number, to: number) => v > from && v < to;
  const rimColour = (v: number) => {
    // The braking surface, ground lighter; an accent line on deep rims
    if (brakeTrack && (within(v, 0.01, 0.11) || within(v, 0.89, 0.99)))
      return rim.clone().lerp(WHITE, 0.045);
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
        segments: 160,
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
        segments: 160,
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
  // (Cut in as many segments as the rim: where they meet is a true circle)
  const { profile } = tyreProfile(half, lay.tyreWidth);
  const tan = srgb(0xc29a62);
  const rubber = srgb(0x1f1f23);
  parts.add(
    'rubber',
    revolve(profile, {
      segments: 160,
      breaks: spec.tanWall ? [0.26, 0.74] : [],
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
      style === 'spoked' ? 'steel' : 'black',
      mergeGeometries(spokes.map((g) => prepare(g)))!,
      style === 'spoked' ? srgb(0xc9ccd2) : undefined,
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
          (t) => rounded(0.0018, lerp(0.009, 0.007, t), 0.0008, 2),
          { caps: true, lateral: v3(0, 0, 1) },
        ),
        srgb(0x55585e),
      );
      // Riveted to the braking ring
      if (tol < 0.001)
        parts.add(
          'steel',
          rod(
            v3(
              Math.cos(a + 0.28) * r1,
              Math.sin(a + 0.28) * r1,
              ROTOR_Z - 0.002,
            ),
            v3(
              Math.cos(a + 0.28) * r1,
              Math.sin(a + 0.28) * r1,
              ROTOR_Z + 0.002,
            ),
            0.0046,
            14,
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
  const frame = new Parts(tonesOf(spec));
  const crank = new Parts(tonesOf(spec));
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
      /** Between its stations, m: finer round a tight bend */
      step?: number;
    } = {},
  ) => {
    const path = [from, ...(options.through ?? []), to];
    (options.body ?? frameBody).add(
      solid(path, section, { lateral: options.lateral, step: options.step }),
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
  // The moulded and forged pieces, kept on the device once made (see
  // model-cache.ts), by what shapes them: each is one colour all over, so
  // the same frame in another paint is a copy repainted, not a second of
  // moulding again
  const mouldKey = JSON.stringify([
    spec.frame,
    spec.size,
    spec.tyreWidth,
    detail,
  ]);
  const moulding = (
    piece: string,
    body: Moulded,
    cell: number,
    colour: THREE.Color,
    part: Budgeted = 'forged',
  ) => {
    // A step towards the blueprint: the page never asks for it
    const g = modelCache
      .geometry(
        `${piece}|${mouldKey}`,
        () => reduce(body.mesh(cell), budgetOf(part, detail)),
        true,
      )
      .clone();
    const colours = g.getAttribute('color');
    for (let v = 0; v < colours.count; v += 1)
      colours.setXYZ(v, colour.r, colour.g, colour.b);
    return g;
  };
  /** A solid added to a forged piece, blended in over `fillet` m */
  const forge = (
    body: Moulded,
    path: THREE.Vector3[],
    section: (t: number) => Section,
    fillet = 0.006,
    lateral?: THREE.Vector3,
    round?: number,
  ) =>
    body.add(
      solid(path, section, { lateral, step: 0.008, round }),
      () => WHITE,
      fillet,
    );
  const DARK = srgb(0x3b3e45);
  const BLACK = srgb(0x1b1c20);
  const lerpV = (a: THREE.Vector3, b: THREE.Vector3, t: number) =>
    a.clone().lerp(b, t);
  /**
   * The rubber boot where a cable or a hose goes into the frame: moulded
   * round it, spreading onto the tube, so it is seen to go in
   */
  const port = (outside: THREE.Vector3, inside: THREE.Vector3) => {
    const at = lerpV(outside, inside, 0.55);
    const dir = inside.clone().sub(outside).normalize();
    frame.add(
      'black',
      revolve(
        [
          [0.0, -0.007],
          [0.0031, -0.007],
          [0.0037, -0.002],
          [0.0052, 0.002],
          [0.0054, 0.006],
          [0.0, 0.006],
        ],
        { segments: 16 },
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
  const headSection = (t: number) =>
    aero
      ? kamm(lerp(0.048, 0.056, t), lerp(0.075, 0.076, t), 1)
      : classic
        ? circle(0.0165, 24)
        : circle(lerp(0.024, 0.03, t) + 0.003 * smooth(0.8, 1, t), 24);
  tube(headTop.clone().addScaledVector(steer, -0.012), headBottom, headSection);
  // The gap the fork turns in, closed by the lower bearing's seal: a dark
  // collar whose crisp edges are the frame's and the fork's
  const crownTop = headBottom.clone().addScaledVector(steer, 0.0035);
  frame.add(
    'black',
    sweep(
      [
        headBottom.clone().addScaledVector(steer, -0.0025),
        headBottom.clone().addScaledVector(steer, 0.0042),
      ],
      () => fittedEllipse(headSection(1), 0.0006 + builtWithin()),
      { caps: true, dome: 0.1 },
    ),
    srgb(0x101114),
  );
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
  tube(seatTop.clone().addScaledVector(lay.seatDir, -0.022), topEnd, (t) =>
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
    const chainFrom = v3(bb.x - 0.01, bb.y + 0.004, side * 0.027);
    // Drawn in and flattened between the tyre and the chainrings
    const waist = v3(
      lerp(bb.x, rearAxle.x, 0.18),
      lerp(bb.y, rearAxle.y, 0.18) + 0.001,
      side * Math.max(0.0295, lay.tyreWidth / 2 + 0.009),
    );
    const chainMid = v3(
      lerp(bb.x, rearAxle.x, 0.45),
      lerp(bb.y, rearAxle.y, 0.45) - (style === 'endurance' ? 0.006 : 0),
      side * (lay.tyreWidth / 2 + 0.017),
    );
    tube(
      chainFrom,
      dropout.clone().add(v3(0.004, 0.002)),
      (t) =>
        ellipse(
          lerp(0.0115, lerp(0.022, 0.011, t), smooth(0.24, 0.45, t)),
          lerp(0.03, 0.015, t),
          18,
        ),
      { through: [waist, chainMid], fillet: moulded * 0.8 },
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
    // The headset's lower cup, between the lug and the fork's crown
    frame.add(
      'steel',
      revolve(
        eased(
          [
            [0.015, -0.0025],
            [0.0196, -0.0025],
            [0.0204, 0.002],
            [0.0196, 0.0065],
            [0.015, 0.0065],
          ],
          0.0008,
        ),
        { segments: 40, closed: true },
      )
        .applyQuaternion(
          new THREE.Quaternion().setFromUnitVectors(v3(0, 0, 1), steer),
        )
        .translate(headBottom.x, headBottom.y, 0),
      srgb(0xc9ccd2),
    );
    lug(
      seatTop.clone().addScaledVector(lay.seatDir, -0.022),
      lay.seatDir,
      0.0155,
    );
  }
  // Fork: one piece, up a blade, over the tyre under the head tube, down the
  // other, as it is laid up in its mould; the bearing's race on its crown
  const crownCentre = headBottom.clone().addScaledVector(steer, 0.02);
  const legs = lay.tyreWidth / 2 + 0.014;
  {
    const lean = v3(Math.sin(deg(73)), Math.cos(deg(73)));
    const shoulder = crownCentre.clone().addScaledVector(steer, 0.026);
    const half = (side: 1 | -1) => {
      const end = v3(frontAxle.x, frontAxle.y + 0.004, side * 0.05);
      const top = shoulder.clone().setZ(side * (legs + 0.001));
      return [
        end,
        lerpV(end, top, 0.5).addScaledVector(lean, classic ? 0.012 : 0.004),
        lerpV(end, top, 0.85).addScaledVector(lean, classic ? 0.004 : 0.001),
        top,
        crownCentre
          .clone()
          .addScaledVector(steer, 0.006)
          .setZ(side * legs * 0.72),
      ];
    };
    // Deep fore and aft, thin across; fuller over the crown
    const deep = aero
      ? [0.026, 0.054, 0.066]
      : classic
        ? [0.014, 0.028, 0.032]
        : [0.02, 0.04, 0.054];
    const thick = aero
      ? [0.015, 0.022, 0.032]
      : classic
        ? [0.012, 0.018, 0.026]
        : [0.014, 0.021, 0.029];
    const over = ([tip, blade, crown]: number[], t: number) => {
      const f = 1 - Math.abs(2 * t - 1);
      return f < 0.8
        ? lerp(tip, blade, f / 0.8)
        : lerp(blade, crown, smooth(0.8, 1, f));
    };
    tube(
      half(1)[0],
      half(-1)[0],
      (t) => ellipse(over(deep, t), over(thick, t), 24),
      {
        through: [...half(1).slice(1), ...half(-1).slice(1).reverse()],
        lateral: lean,
        bands: [
          [0.03, 0.075, accent],
          [0.925, 0.97, accent],
        ],
        body: forkBody,
        step: 0.005,
      },
    );
    tube(
      crownTop,
      crownCentre,
      () => circle(classic ? 0.0165 : aero ? 0.028 : 0.0325, 28),
      { body: forkBody, fillet: 0.02 },
    );
  }
  for (const side of [1, -1])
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

  // ---- Cockpit: spacers, stem, bar, tape, hoods
  const stemFrom = headTop.clone().addScaledVector(steer, -0.035);
  const cockpit: Material = aero ? 'carbon' : 'alloy';
  const cockpitColour = aero ? BLACK : classic ? srgb(0xc9ccd2) : DARK;
  const c0 = lay.barClamp;
  const up = steer.clone().negate();
  const along = (d: number) => headTop.clone().addScaledVector(up, d);
  const barBody = new Moulded();
  if (classic) {
    // A quill stem, forged in one: up out of the head tube, then forward to
    // the bar's clamp
    const rise = along(0.075);
    forge(barBody, [along(-0.004), rise], () => circle(0.0112, 20));
    forge(
      barBody,
      [rise, c0],
      (t) => ellipse(0.023, lerp(0.026, 0.024, t), 20),
      0.008,
    );
    forge(
      barBody,
      [c0.clone().setZ(-0.022), c0.clone().setZ(0.022)],
      () => circle(0.0178, 24),
      0.006,
      v3(1, 0, 0),
    );
    // The headset's cups and lock nut
    frame.add(
      'steel',
      revolve(
        eased(
          [
            [0.0112, 0.009],
            [0.019, 0.009],
            [0.0195, 0.014],
            [0.0165, 0.0155],
            [0.0165, 0.0205],
            [0.0112, 0.0215],
          ],
          0.0008,
        ),
        { segments: 32 },
      )
        .applyQuaternion(
          new THREE.Quaternion().setFromUnitVectors(v3(0, 0, 1), up),
        )
        .translate(headTop.x, headTop.y, 0),
      srgb(0xc9ccd2),
    );
  } else {
    // The stem, forged with its clamp round the steerer; on the aero bike
    // the bar's wing grows out of it, one carbon piece
    forge(barBody, [along(0.0205), along(0.0525)], () =>
      aero ? ellipse(0.038, 0.05, 28) : circle(0.0205, 28),
    );
    forge(
      barBody,
      [stemFrom.clone().addScaledVector(up, 0.002), c0],
      (t) =>
        aero
          ? ellipse(lerp(0.036, 0.046, t), lerp(0.034, 0.024, t), 24)
          : ellipse(lerp(0.036, 0.034, t), lerp(0.036, 0.033, t), 24),
      aero ? 0.014 : 0.008,
    );
    if (aero) {
      const [left, right] = [barPath(lay, 1), barPath(lay, -1)];
      forge(
        barBody,
        [left[3], left[2], left[1], left[0], right[1], right[2], right[3]],
        (t) => {
          // (Round, and as thin as the bar, before the tape begins)
          const out = Math.abs(2 * t - 1);
          return ellipse(
            lerp(0.021, 0.0236, smooth(0.5, 0.76, out)),
            lerp(0.052, 0.0236, smooth(0.4, 0.76, out)),
            28,
          );
        },
        0.022,
        v3(0, 1, 0),
      );
    } else {
      // The clamp round the bar, its faceplate's parting line, four bolts
      forge(
        barBody,
        [c0.clone().setZ(-0.0225), c0.clone().setZ(0.0225)],
        () => circle(0.0205, 28),
        0.006,
        v3(1, 0, 0),
      );
      frame.add(
        'black',
        box(0.0011, 0.0396, 0.0444, 0.0004).translate(c0.x + 0.006, c0.y, 0),
        srgb(0x101114),
      );
      for (const dy of [-0.0135, 0.0135])
        for (const dz of [-0.015, 0.015])
          frame.add(
            'steel',
            rod(
              v3(c0.x + 0.012, c0.y + dy, dz),
              v3(c0.x + 0.0162, c0.y + dy, dz),
              0.0027,
              10,
            ),
            BOLT,
          );
      // The two pinch bolts at the back of the steerer's clamp
      for (const d of [0.029, 0.044]) {
        const at = along(d).add(v3(-0.0185, 0));
        frame.add(
          'steel',
          rod(at.clone().setZ(-0.0095), at.clone().setZ(0.0095), 0.003, 10),
          BOLT,
        );
      }
    }
    // The headset's cover, from the head tube's top onto the stem
    frame.add(
      aero ? 'paint' : 'black',
      sweep(
        [along(0.0115), along(0.0205)],
        (t) =>
          aero
            ? ellipse(lerp(0.047, 0.0385, t), lerp(0.0735, 0.0515, t), 32)
            : circle(lerp(0.0238, 0.0212, t), 32),
        { caps: true, dome: 0.05, colour: aero ? () => paint : undefined },
      ),
      aero ? undefined : BLACK,
    );
    // The top cap, its bolt sunk in the middle
    const cap = (g: THREE.BufferGeometry) =>
      g
        .applyQuaternion(
          new THREE.Quaternion().setFromUnitVectors(v3(0, 0, 1), up),
        )
        .translate(along(0.0525).x, along(0.0525).y, 0);
    frame.add(
      'black',
      cap(
        revolve(
          eased(
            [
              [0.0, -0.002],
              [0.0165, -0.002],
              [0.0165, 0.0026],
              [0.0135, 0.0036],
              [0.0055, 0.0036],
              [0.005, 0.0012],
              [0.0, 0.0012],
            ],
            0.0007,
          ),
          { segments: 32 },
        ),
      ),
      BLACK,
    );
    frame.add(
      'steel',
      cap(rod(v3(0, 0, 0.0008), v3(0, 0, 0.0026), 0.0036, 10)),
      BOLT,
    );
  }
  frame.add(cockpit, moulding('cockpit', barBody, 0.0026, cockpitColour));

  // The hoods: each lever's body clamped over the bar where it turns down,
  // long and a little waisted, blending up into the pommel at its front and
  // down over the blade's pivot. Moulded once, mirrored for the right
  const hoodBody = new Moulded();
  {
    const at = (x: number, y: number) =>
      v3(c0.x + x, c0.y + y, lay.barWidth / 2);
    forge(
      hoodBody,
      [at(0.048, -0.006), at(0.075, 0), at(0.1, 0.0065), at(0.127, 0.0115)],
      (t) => {
        const waist = 1 - 0.1 * Math.sin(Math.PI * Math.min(1, t * 1.5));
        return ellipse(
          lerp(0.0318, 0.0285, t) * waist,
          lerp(0.0325, 0.036, smooth(0.15, 0.8, t)) * waist,
          24,
        );
      },
      0.006,
      undefined,
      0.012,
    );
    forge(
      hoodBody,
      [at(0.103, 0.004), at(0.116, 0.021), at(0.123, 0.036)],
      (t) => ellipse(lerp(0.027, 0.0205, t), lerp(0.031, 0.021, t), 24),
      0.02,
      undefined,
      0.009,
    );
    const rubber = srgb(0x1d1e22);
    const left = moulding('hood', hoodBody, 0.002, rubber, 'hood');
    frame.add('black', mirrorZ(left));
    frame.add('black', left);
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
    // The bar as far as its tape; on the aero bike it is the cockpit's wing
    frame.add(
      cockpit,
      sweep(
        [...path.slice(aero ? 2 : 0, 3), lerpV(path[2], path[3], 0.12)],
        (t) => circle(!aero && t < 0.25 ? 0.0159 : 0.0119, 20),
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
              ? // (From the road the bar's few sides need more over them)
                lerp(0.0131, 0.0136, smooth(0, band * 0.4, t)) +
                  (builtWithin() >= 0.001 ? 0.0024 : 0)
              : lerp(0.0139, 0.0147, smooth(band, band * 2.2, t)) +
                  (builtWithin() >= 0.001 ? 0.0012 : 0),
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
    const c = lay.barClamp;
    const w = lay.barWidth / 2;
    const at = (x: number, y: number, dz = 0) =>
      v3(c.x + x, c.y + y, side * (w + dz));
    // The brake lever's blade, from its pivot down along the drop: narrow at
    // the top, broad and flat where the fingers pull
    const blade = [
      at(0.118, -0.008),
      at(0.1285, -0.034),
      at(0.1265, -0.066, lay.flare * 0.3),
      at(0.112, -0.102, lay.flare * 0.6),
    ];
    frame.add(
      'alloy',
      sweep(
        blade,
        (t) =>
          rounded(
            lerp(0.0125, 0.0195, smooth(0.1, 0.75, t)),
            lerp(0.0115, 0.0072, smooth(0, 0.5, t)),
            0.0034,
            4,
          ),
        { caps: true, dome: 1, rings: 26 },
      ),
    );
    // The lever's own body, out of the rubber: the blade's root between two
    // cheeks, the pin it turns on through both
    frame.add(
      'alloy',
      sweep(
        [at(0.1155, 0.004), at(0.118, -0.0085), at(0.1205, -0.02)],
        (t) =>
          rounded(
            lerp(0.0215, 0.0185, t),
            lerp(0.021, 0.0135, t),
            classic ? 0.0062 : 0.004,
            4,
          ),
        { caps: true, dome: classic ? 1 : 0.4, lateral: v3(0, 0, 1) },
      ),
      classic ? undefined : srgb(0x2a2c31),
    );
    frame.add(
      'steel',
      rod(at(0.1195, -0.0125, -0.0112), at(0.1195, -0.0125, 0.0112), 0.003, 12),
      BOLT,
    );
    // The shift paddle behind it
    if (!classic)
      frame.add(
        'black',
        sweep(
          [
            at(0.111, -0.016, -0.004),
            at(0.1165, -0.036, -0.004),
            at(0.1155, -0.062, lay.flare * 0.3 - 0.004),
          ],
          (t) => rounded(lerp(0.01, 0.017, t), 0.0042, 0.002, 3),
          { caps: true, dome: 1 },
        ),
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

  // The computer, out in front of the bar on its mount: a dark unit under
  // glass, its screen lit: the speed, the power, the climb ahead
  {
    const c = lay.barClamp;
    const unit = v3(c.x + 0.066, c.y + 0.008);
    frame.add(
      'black',
      sweep(
        [
          v3(c.x + 0.012, c.y - 0.013),
          v3(c.x + 0.036, c.y - 0.012),
          v3(unit.x, unit.y - 0.002),
        ],
        (t) => rounded(lerp(0.03, 0.02, t), 0.0055, 0.0024, 3),
        { caps: true },
      ),
    );
    // The quarter-turn it locks into, on the arm's end
    frame.add(
      'black',
      new THREE.CylinderGeometry(
        0.0125,
        0.0125,
        0.008,
        builtWithin() > 0 ? 6 : 24,
        1,
        builtWithin() > 0,
      ).translate(unit.x, unit.y, 0),
    );
    const tilt = -0.14;
    const place = (g: THREE.BufferGeometry) =>
      g.rotateZ(tilt).translate(unit.x, unit.y + 0.008, 0);
    // Seen from above: long along x, rounded corners, a bevel round it
    const slab = (l: number, w: number, h: number, r: number, y: number) =>
      place(
        box(l, w, h, r)
          .rotateX(-Math.PI / 2)
          .translate(0, y, 0),
      );
    frame.add('black', slab(0.083, 0.05, 0.014, 0.009, 0), srgb(0x17181b));
    frame.add('saddle', slab(0.077, 0.0445, 0.0012, 0.006, 0.0072));
    // Laid on the glass: `right` and `up` as the rider reads it, m
    const print = (
      right: number,
      ahead: number,
      w: number,
      l: number,
      colour: THREE.Color,
      over = 0,
    ) =>
      frame.add(
        'lamp',
        place(
          new THREE.PlaneGeometry(l, w)
            .rotateX(-Math.PI / 2)
            .translate(ahead, 0.0081 + over, -right),
        ),
        colour,
      );
    print(0, 0.001, 0.037, 0.062, srgb(0x0d2230));
    if (builtWithin() < 0.001) {
      const ink = srgb(0x9fb4bf);
      // A digit's seven segments: top, upper right, lower right, bottom,
      // lower left, upper left, middle
      const DIGITS = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111];
      const digit = (n: number, x: number, y: number, k: number) => {
        const [w, h, t] = [k * 0.5, k, k * 0.13];
        const bars: [number, number, number, number][] = [
          [0, h / 2, w, t],
          [w / 2, h / 4, t, h / 2],
          [w / 2, -h / 4, t, h / 2],
          [0, -h / 2, w, t],
          [-w / 2, -h / 4, t, h / 2],
          [-w / 2, h / 4, t, h / 2],
          [0, 0, w, t],
        ];
        bars.forEach(([bx, by, bw, bh], i) => {
          if (DIGITS[n] & (1 << i)) print(x + bx, y + by, bw, bh, ink, 0.0003);
        });
      };
      print(0, 0.0295, 0.037, 0.005, accent, 0.0002);
      [3, 6].forEach((n, i) => digit(n, -0.0095 + i * 0.0095, 0.0165, 0.0125));
      print(0.0045, 0.0105, 0.0016, 0.0016, ink, 0.0003);
      digit(4, 0.0105, 0.014, 0.008);
      print(0, 0.006, 0.033, 0.0004, ink, 0.0003);
      [2, 4, 8].forEach((n, i) =>
        digit(n, -0.011 + i * 0.0085, -0.002, 0.0095),
      );
      print(0, -0.0105, 0.033, 0.0004, ink, 0.0003);
      // The climb: bars rising, each in its slope's colour
      [2, 3, 4, 6, 8, 9, 11, 12].forEach((h, i) =>
        print(
          -0.0144 + i * 0.0041,
          -0.0285 + h * 0.0006,
          0.0035,
          h * 0.0012,
          ECHO[i < 3 ? 3 : i < 6 ? 0 : 2],
          0.0003,
        ),
      );
    }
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
    // (Clear of the saddle's clamp on a short post)
    const height = 1 - Math.max(0.26, 0.05 / seatTop.distanceTo(postTop));
    const at = lerpV(seatTop, postTop, height).addScaledVector(
      back,
      (aero ? 0.026 : 0.0136) + 0.009,
    );
    const turn = Math.atan2(lay.seatDir.y, lay.seatDir.x) - Math.PI / 2;
    const place = (g: THREE.BufferGeometry, out: number) =>
      g.rotateZ(turn).translate(at.x + back.x * out, at.y + back.y * out, 0);
    frame.add('black', place(box(0.018, 0.05, 0.026, 0.006), 0));
    // Three cells under one lens
    for (const up of [-0.0135, 0, 0.0135])
      frame.add(
        'lamp',
        place(box(0.008, 0.0115, 0.018, 0.0028).translate(0, up, 0), 0.0105),
        srgb(0xb80006),
      );
    // Its strap round the post
    const strap = lerpV(seatTop, postTop, height);
    if (builtWithin() < 0.0015)
      frame.add(
        'black',
        sweep(
          [-0.005, 0.005].map((d) =>
            strap.clone().addScaledVector(lay.seatDir, d),
          ),
          () => (aero ? kamm(0.028, 0.048, -1) : circle(0.0148, 24)),
          { caps: true },
        ),
        BLACK,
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
      sweep(
        [collarAt(-0.003), collarAt(0.0045)],
        () => ellipse(0.036, 0.0525, 36),
        { caps: true, dome: 0.12 },
      ),
      BLACK,
    );
  else if (!classic) {
    frame.add(
      'alloy',
      revolve(
        eased(
          [
            [0.0137, -0.009],
            [0.0186, -0.009],
            [0.0198, -0.007],
            [0.0198, 0.004],
            [0.0186, 0.006],
            [0.0135, 0.006],
          ],
          0.0008,
        ),
        { segments: 40, closed: true },
      )
        .applyQuaternion(
          new THREE.Quaternion().setFromUnitVectors(v3(0, 0, 1), lay.seatDir),
        )
        .translate(seatTop.x, seatTop.y, 0),
      BLACK,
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
  const brakeColour = classic ? undefined : srgb(0x2b2d32);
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
      /** Along the leg or the stay it lies on, towards its hose */
      lie: THREE.Vector3,
      hoseTo: THREE.Vector3[],
    ) => {
      const at = v3(
        axle.x + Math.cos(angle) * radius,
        axle.y + Math.sin(angle) * radius,
        ROTOR_Z,
      );
      // The body: two halves either side of the rotor, joined over it
      const turn = Math.atan2(lie.y, lie.x);
      const body = box(0.05, 0.02, 0.028, 0.006);
      body.rotateZ(turn).translate(at.x, at.y, at.z + 0.002);
      frame.add('black', body);
      // The slot the rotor runs in, darker, cut in its inner face
      const slot = box(0.05, 0.025, 0.0042, 0.002);
      slot.rotateZ(turn).translate(at.x, at.y, ROTOR_Z);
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
          (t) => rounded(lerp(0.02, 0.014, t), lerp(0.044, 0.046, t), 0.005, 3),
          { caps: true, lateral: v3(0, 0, 1) },
        ),
      );
      // Two mounting bolts' heads on the outside
      for (const k of [-1, 1]) {
        const bolt = at
          .clone()
          .addScaledVector(lie, 0.017 * k)
          .setZ(at.z + 0.0165);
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
          [
            at
              .clone()
              .addScaledVector(lie, 0.024)
              .setZ(ROTOR_Z + 0.007),
            ...hoseTo,
          ],
          () => circle(0.0025, 8),
          { caps: true },
        ),
      );
      port(hoseTo[hoseTo.length - 2], hoseTo[hoseTo.length - 1]);
    };
    // Front: behind the left fork leg; its axle end at (frontAxle, z 0.05)
    const legDir = crownCentre.clone().sub(frontAxle).normalize();
    const frontAngle = Math.atan2(legDir.y, legDir.x) + deg(24);
    // The blade's middle line runs from z 0.05 at the axle to `legs` at the crown
    const forkLength = crownCentre.distanceTo(frontAxle);
    const legZ = (d: number) => lerp(0.05, legs, d / forkLength);
    const frontMount = frontAxle
      .clone()
      .addScaledVector(legDir, 0.07)
      .add(v3(-0.006, 0))
      .setZ(legZ(0.07) - 0.002);
    caliper(frontAxle, frontAngle, 0.073, frontMount, legDir, [
      frontAxle
        .clone()
        .addScaledVector(legDir, 0.12)
        .add(v3(-0.02, 0))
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
    const rearAngle = Math.atan2(stayDir.y, stayDir.x) + deg(26);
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
    caliper(rearAxle, rearAngle, 0.063, rearMount, stayDir, [
      rearAxle
        .clone()
        .addScaledVector(stayDir, 0.105)
        .add(v3(0, 0.018))
        .setZ(stayZ(0.105)),
      // Into the stay through its port
      rearAxle
        .clone()
        .addScaledVector(stayDir, 0.135)
        .add(v3(0, -0.008))
        .setZ(stayZ(0.135)),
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
                .setZ(side * (lay.rimHalf + 0.0145)),
              // Down over the shoe's outer face, bolted to it
              pad
                .clone()
                .addScaledVector(dir, -0.003)
                .setZ(side * (lay.rimHalf + 0.0145)),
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
        const nut = pad.clone().setZ(side * (lay.rimHalf + 0.012));
        frame.add(
          'steel',
          rod(nut, nut.clone().setZ(side * (lay.rimHalf + 0.0205)), 0.0034, 10),
          BOLT,
        );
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
    // Their cables: from under the bar round to the front caliper's arm;
    // into the top tube behind the head, out by the seat tube to the rear's
    const housing = (points: THREE.Vector3[]) =>
      frame.add(
        'black',
        sweep(points, () => circle(0.0024, 8), { caps: true }),
        BLACK,
      );
    const bar = lay.barClamp;
    const arm = crownCentre.clone().add(v3(0.03, 0.012, 0.022));
    // Out from under the tape, along the bar's belly, then away
    const tapeZ = lay.barWidth / 2 - 0.05;
    const under = (side: 1 | -1) => [
      v3(bar.x + 0.005, bar.y - 0.0105, side * (tapeZ + 0.012)),
      v3(bar.x + 0.005, bar.y - 0.0145, side * (tapeZ - 0.014)),
    ];
    housing([
      ...under(1),
      v3(bar.x + 0.034, bar.y - 0.05, 0.058),
      v3(lerp(bar.x, arm.x, 0.7) + 0.02, lerp(bar.y, arm.y, 0.62), 0.034),
      arm,
    ]);
    const enter = lerpV(topEnd, seatTop, 0.16).add(v3(0, 0.004, -0.0135));
    housing([
      ...under(-1),
      v3(bar.x + 0.022, bar.y - 0.05, -0.06),
      v3(headTop.x + 0.012, headTop.y - 0.012, -0.044),
      enter,
      lerpV(topEnd, seatTop, 0.2).setZ(-0.006),
    ]);
    port(enter, lerpV(topEnd, seatTop, 0.2).setZ(-0.006));
    // (The top tube's axis meets the seat tube 22 mm under its top)
    const leave = lerpV(topEnd, seatTop, 0.86)
      .addScaledVector(lay.seatDir, -0.019)
      .setZ(-0.005);
    const past = seatTop.clone().add(v3(-0.008, -0.046, -0.026));
    // Out of the tube's side through a port, as it went in
    port(lerpV(leave, past, 0.44), lerpV(leave, past, 0.02));
    housing([
      leave,
      past,
      rearAxle
        .clone()
        .addScaledVector(
          stayTop.clone().sub(rearAxle).normalize(),
          lay.wheelRadius + 0.026,
        )
        .add(v3(-0.024, 0.012, -0.02)),
    ]);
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
  const pitchOf = (teeth: number) => 0.0127 / (2 * Math.sin(Math.PI / teeth));
  const ringDark = classic ? srgb(0xb9bcc2) : srgb(0x44474e);
  const ringTooth = classic ? srgb(0xa3a6ac) : srgb(0x62656c);
  const [bigPitch, smallPitch] = ringTeeth.map(pitchOf);
  const crankColour = classic ? srgb(0xc9ccd2) : srgb(0x45484f);
  // Each chainring: its teeth, cut thin, on a band turned thicker with eased
  // edges, whose face catches the light
  const chainring = (teeth: number, inner: number, z: number, half: number) => {
    const pitch = pitchOf(teeth);
    const { geometry } = sprocket(teeth, 0.0022, pitch - 0.0075);
    crank.add('steel', geometry.translate(0, 0, z), ringTooth);
    crank.add(
      'alloy',
      revolve(
        eased(
          [
            [inner, z - half],
            // (Turned in two steps, so its face is not a plain washer)
            [pitch - 0.0135, z - half],
            [pitch - 0.0129, z - half * 0.7],
            [pitch - 0.0062, z - half * 0.7],
            [pitch - 0.0046, z - half * 0.35],
            [pitch - 0.0046, z + half * 0.45],
            [pitch - 0.0068, z + half],
            [inner, z + half],
          ],
          0.0006,
        ),
        { segments: 96, closed: true },
      ),
      ringDark,
    );
  };
  chainring(ringTeeth[0], bigPitch - 0.0215, -0.045, 0.0024);
  chainring(ringTeeth[1], smallPitch - 0.0165, -0.0385, 0.0018);
  // The drive arm and its spider, forged in one: four arms growing out of
  // the axle's boss, waisted, spreading again where they carry the big ring
  // (after a Dura-Ace R9200); the arm deep at the axle, slim at the pedal
  const armSection = (t: number) =>
    ellipse(
      lerp(0.0165, 0.0145, t),
      lerp(0.036, 0.0235, smooth(0, 0.85, t)),
      24,
    );
  const driveArm = new Moulded();
  const ringBolt = bigPitch - 0.0145;
  forge(driveArm, [v3(0, 0, -0.0595), v3(lay.crank, 0, -0.0615)], armSection);
  driveArm.add(
    discSolid(v3(0, 0, -0.0575), 0.0215, 0.0112, 0.003),
    () => WHITE,
    0.008,
  );
  driveArm.add(
    discSolid(v3(lay.crank, 0, -0.0612), 0.0138, 0.0078, 0.003),
    () => WHITE,
    0.006,
  );
  for (let k = 0; k < 4; k += 1) {
    const a = deg(45 + 90 * k);
    const out = (r: number, z: number) =>
      v3(Math.cos(a) * r, Math.sin(a) * r, z);
    forge(
      driveArm,
      [out(0.008, -0.0565), out(0.045, -0.0522), out(ringBolt, -0.0497)],
      (t) =>
        ellipse(
          lerp(0.014, 0.0052, smooth(0, 0.9, t)),
          lerp(0.036, 0.0205, smooth(0, 0.6, t)),
          20,
        ),
      0.012,
    );
    // Its foot on the ring, a round pad under the bolt
    driveArm.add(
      discSolid(out(ringBolt, -0.0484), 0.0105, 0.0032, 0.0022),
      () => WHITE,
      0.006,
    );
    const at = out(ringBolt, 0);
    crank.add(
      'steel',
      rod(at.clone().setZ(-0.047), at.clone().setZ(-0.0538), 0.0042, 16),
      BOLT,
    );
    // Its socket, seen close up only
    if (builtWithin() === 0)
      crank.add(
        'black',
        rod(at.clone().setZ(-0.0535), at.clone().setZ(-0.054), 0.0023, 6),
        srgb(0x101114),
      );
  }
  crank.add('alloy', moulding('drive', driveArm, 0.0021, crankColour));
  const offArm = new Moulded();
  forge(offArm, [v3(0, 0, 0.0595), v3(-lay.crank, 0, 0.0615)], armSection);
  offArm.add(
    discSolid(v3(0, 0, 0.0565), 0.0185, 0.0122, 0.003),
    () => WHITE,
    0.008,
  );
  offArm.add(
    discSolid(v3(-lay.crank, 0, 0.0612), 0.0138, 0.0078, 0.003),
    () => WHITE,
    0.006,
  );
  crank.add('alloy', moulding('off', offArm, 0.0021, crankColour));
  // The axle through the frame, its caps at each end, the pedals' threads
  crank.add('steel', rod(v3(0, 0, -0.055), v3(0, 0, 0.055), 0.012, 20), BOLT);
  for (const [x, z, r] of [
    [0, 0.0692, 0.0118],
    [0, -0.0696, 0.0125],
    [lay.crank, -0.069, 0.0068],
    [-lay.crank, 0.069, 0.0068],
  ]) {
    const s = Math.sign(z);
    crank.add(
      x ? 'steel' : 'black',
      revolve(
        eased(
          [
            [0, z + s * 0.0012],
            [r * 0.42, z + s * 0.0012],
            [r * 0.5, z + s * 0.0024],
            [r * 0.9, z + s * 0.0024],
            [r, z + s * 0.0012],
            [r, z - s * 0.004],
          ],
          0.0005,
        ),
        { segments: 28 },
      ).translate(x, 0, 0),
      x ? BOLT : undefined,
    );
  }

  // Rear derailleur, after the current electronic ones (Dura-Ace R9250),
  // tucked under the cassette: a bolt on the frame's hanger, a full body
  // sweeping back then forward to the pivot the cage turns on, its outer
  // face plated; the cage's bowed plates, a pulley at each end
  const chainZ = -0.045;
  const upper = rearAxle.clone().add(v3(0.004, -0.072, chainZ));
  const lower = rearAxle.clone().add(v3(0.03, -0.142, chainZ));
  const jockeyPitch = pitchOf(11);
  for (const jockey of [upper, lower]) {
    const { geometry } = sprocket(11, 0.0024, 0.0075);
    frame.add(
      'black',
      geometry.translate(jockey.x, jockey.y, jockey.z),
      srgb(0x33353b),
    );
    frame.add(
      'steel',
      rod(
        jockey.clone().setZ(chainZ - 0.0103),
        jockey.clone().setZ(chainZ + 0.0085),
        0.0036,
        12,
      ),
      BOLT,
    );
    frame.add(
      'alloy',
      rod(
        jockey.clone().setZ(chainZ - 0.0026),
        jockey.clone().setZ(chainZ + 0.0026),
        0.0078,
        20,
      ),
      DARK,
    );
  }
  {
    const reach = upper.distanceTo(lower);
    // Drawn along the cage: the upper pulley at 0, the lower at `reach`
    const [r0, r1] = [0.0135, 0.0145];
    const shape = new THREE.Shape();
    shape.absarc(reach, 0, r1, -Math.PI * 0.62, Math.PI * 0.62, false);
    shape.quadraticCurveTo(reach * 0.55, 0.0045, r0 * 0.5, r0 * 0.88);
    shape.absarc(0, 0, r0, Math.PI * 0.34, Math.PI * 1.66, false);
    shape.quadraticCurveTo(
      reach * 0.5,
      -0.0125,
      reach + r1 * Math.cos(Math.PI * 0.62),
      -r1 * Math.sin(Math.PI * 0.62),
    );
    // Lightened: a long window between the pulleys
    const window = new THREE.Path();
    window.moveTo(reach * 0.36, -0.0052);
    window.quadraticCurveTo(reach * 0.52, -0.0066, reach * 0.66, -0.0072);
    window.quadraticCurveTo(reach * 0.7, -0.001, reach * 0.64, 0.0028);
    window.quadraticCurveTo(reach * 0.5, 0.0022, reach * 0.37, 0.0018);
    window.quadraticCurveTo(reach * 0.33, -0.002, reach * 0.36, -0.0052);
    shape.holes.push(window);
    const turn = Math.atan2(lower.y - upper.y, lower.x - upper.x);
    for (const z of [chainZ - 0.0088, chainZ + 0.0065])
      frame.add(
        'alloy',
        new THREE.ExtrudeGeometry(shape, {
          depth: 0.0012,
          bevelEnabled: builtWithin() === 0,
          bevelThickness: 0.0005,
          bevelSize: 0.0005,
          bevelSegments: 1,
          curveSegments: builtWithin() > 0 ? 3 : 14,
        })
          .rotateZ(turn)
          .translate(upper.x, upper.y, z),
        classic ? undefined : z < chainZ ? srgb(0x4a4d55) : DARK,
      );
  }
  // The right dropout's outer face, the bolt through the hanger
  const dropZ = -(lay.rearSpacing + 0.003);
  const bKnuckle = rearAxle.clone().add(v3(-0.012, -0.03, dropZ - 0.009));
  const pKnuckle = upper.clone().add(v3(-0.013, 0.008, 0));
  // The body, machined: a broad swoosh from the hanger back and round to the
  // cage's pivot, its raised face over it, a knuckle in from each end
  const mechColour = classic ? srgb(0xc9ccd2) : srgb(0x34363d);
  const mechFace = dropZ - 0.0175;
  {
    const body = (inset: number) => {
      const [rb, rp] = [0.0128 - inset, 0.0152 - inset];
      const b = bKnuckle;
      const p = pKnuckle;
      const shape = new THREE.Shape();
      shape.moveTo(b.x + rb * 0.75, b.y + rb * 0.66);
      shape.absarc(b.x, b.y, rb, deg(41), deg(150), false);
      shape.bezierCurveTo(
        b.x - 0.027 + inset,
        b.y - 0.006,
        b.x - 0.028 + inset,
        p.y - 0.004 + inset,
        p.x - rp * 0.5,
        p.y - rp * 0.866,
      );
      shape.absarc(p.x, p.y, rp, deg(240), deg(425), false);
      shape.bezierCurveTo(
        p.x - 0.006,
        p.y + 0.019 - inset,
        b.x + 0.004 - inset,
        b.y - 0.021 + inset,
        b.x + rb * 0.75,
        b.y + rb * 0.66,
      );
      return shape;
    };
    const plate = (inset: number, front: number, back: number, ease: number) =>
      toCreasedNormals(
        new THREE.ExtrudeGeometry(body(inset + ease), {
          depth: back - front - ease * 2,
          bevelEnabled: true,
          bevelThickness: ease,
          bevelSize: ease,
          bevelSegments: builtWithin() > 0 ? 1 : 3,
          curveSegments: builtWithin() > 0 ? 3 : 12,
        }),
        deg(40),
      ).translate(0, 0, front + ease);
    frame.add('alloy', plate(0, mechFace, dropZ - 0.003, 0.0022), mechColour);
    // The parallelogram's outer link over it, from pivot to pivot, bowed
    // back with the body and cut to an edge along its front
    const link = new THREE.Shape();
    {
      const [b, p] = [bKnuckle, pKnuckle];
      link.moveTo(b.x + 0.0045, b.y - 0.0075);
      link.lineTo(b.x - 0.0085, b.y - 0.004);
      link.quadraticCurveTo(
        b.x - 0.0195,
        (b.y + p.y) / 2,
        p.x - 0.0105,
        p.y + 0.002,
      );
      link.lineTo(p.x + 0.0005, p.y + 0.0088);
      link.quadraticCurveTo(
        b.x - 0.004,
        (b.y + p.y) / 2,
        b.x + 0.0045,
        b.y - 0.0075,
      );
    }
    if (builtWithin() < 0.001)
      frame.add(
        'alloy',
        toCreasedNormals(
          new THREE.ExtrudeGeometry(link, {
            depth: 0.0022,
            bevelEnabled: true,
            bevelThickness: 0.0007,
            bevelSize: 0.0007,
            bevelSegments: 2,
            curveSegments: 12,
          }),
          deg(40),
        ).translate(0, 0, mechFace - 0.0026),
        classic ? srgb(0xdfe1e5) : srgb(0x6a6d75),
      );
    frame.add(
      'alloy',
      rod(
        pKnuckle.clone().setZ(dropZ - 0.004),
        pKnuckle.clone().setZ(chainZ - 0.0095),
        0.0138,
        24,
      ),
      mechColour,
    );
    // Its foot on the cage's outer plate, which turns with it
    if (builtWithin() < 0.0015)
      frame.add(
        'alloy',
        sweep(
          [
            pKnuckle.clone().setZ(chainZ - 0.0088),
            lerpV(upper, lower, 0.12).setZ(chainZ - 0.0088),
          ],
          (t) => rounded(0.0022, lerp(0.024, 0.02, t), 0.0009, 2),
          { caps: true, dome: 1, lateral: v3(0, 0, 1) },
        ),
        classic ? undefined : srgb(0x4a4d55),
      );
    // Bright bolts where it turns, on the hanger and at the cage
    const z = mechFace - 0.0036;
    for (const at of [bKnuckle, pKnuckle]) {
      const head = at.clone().setZ(z);
      frame.add(
        'steel',
        rod(head, head.clone().setZ(mechFace + 0.001), 0.0062, 24),
        BOLT,
      );
      // Its hex socket
      if (builtWithin() < 0.0015)
        frame.add(
          'black',
          rod(head.clone().setZ(z - 0.0002), head, 0.0032, 6),
          srgb(0x101114),
        );
    }
  }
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
  // The classic's shifters: a pair of levers on the down tube, each on its
  // boss, their cables along the tube's sides down to the bottom bracket
  if (classic) {
    const head = headBottom.clone().addScaledVector(steer, -0.02);
    const down = bb.clone().sub(head).normalize();
    const over = v3(-down.y, down.x).multiplyScalar(-Math.sign(down.x) || 1);
    if (over.y < 0) over.negate();
    const boss = lerpV(head, bb, 0.24);
    for (const side of [1, -1]) {
      const at = (d: number, up: number, z: number) =>
        boss
          .clone()
          .addScaledVector(down, d)
          .addScaledVector(over, up)
          .setZ(side * z);
      frame.add('alloy', rod(at(0, 0, 0.012), at(0, 0, 0.0245), 0.0088, 20));
      frame.add(
        'steel',
        rod(at(0, 0, 0.0245), at(0, 0, 0.0265), 0.0052, 12),
        BOLT,
      );
      frame.add(
        'alloy',
        sweep(
          [
            at(0.002, 0, 0.0215),
            at(-0.014, 0.012, 0.0222),
            at(-0.034, 0.021, 0.0236),
            at(-0.05, 0.0245, 0.0245),
          ],
          (t) =>
            rounded(lerp(0.0042, 0.005, t), lerp(0.0085, 0.0105, t), 0.002, 3),
          { caps: true, dome: 1, lateral: v3(0, 0, 1) },
        ),
      );
      frame.add(
        'steel',
        sweep(
          [
            at(0.004, -0.0078, 0.0195),
            at(0.05, -0.0085, 0.0134),
            bb
              .clone()
              .addScaledVector(down, -0.02)
              .addScaledVector(over, -0.0132)
              .setZ(side * 0.008),
          ],
          () => circle(0.0008, 6),
        ),
        BOLT,
      );
    }
  }
  // Front derailleur: a cage over the big ring, clamped to the seat tube
  for (const z of [-0.0525, -0.0375])
    frame.add(
      'alloy',
      sweep(
        arc(bb, bigPitch + 0.012, deg(108), deg(142), 6, z),
        () => rounded(0.0018, 0.019, 0.0008, 3),
        { caps: true },
      ),
      classic ? undefined : srgb(0x4a4d55),
    );
  // The cage's plates held together: a bridge across at its tail and
  // another at its nose, under the body
  for (const angle of [deg(110), deg(140)]) {
    const r = bigPitch + 0.02;
    const at = v3(bb.x + Math.cos(angle) * r, bb.y + Math.sin(angle) * r);
    frame.add(
      'alloy',
      rod(at.clone().setZ(-0.0532), at.clone().setZ(-0.0368), 0.0032, 10),
      classic ? undefined : srgb(0x4a4d55),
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
  {
    const body = new Moulded();
    forge(
      body,
      [
        fdTab.clone().setZ(-0.015),
        fdAt.clone().add(v3(0.002, 0.008)).setZ(-0.03),
        fdAt.clone().add(v3(0, 0.002)).setZ(-0.05),
      ],
      (t) => ellipse(lerp(0.026, 0.02, t), lerp(0.03, 0.018, t), 22),
      0.006,
      v3(1, 0, 0),
    );
    // The motor's housing, up behind the arm
    forge(
      body,
      [
        fdTab.clone().addScaledVector(lay.seatDir, 0.016).setZ(-0.03),
        fdTab.clone().addScaledVector(lay.seatDir, -0.012).setZ(-0.034),
      ],
      () => ellipse(0.02, 0.026, 22),
      0.008,
    );
    frame.add(
      'alloy',
      moulding(
        'front-mech',
        body,
        0.0018,
        classic ? srgb(0xc9ccd2) : srgb(0x2f3137),
        'mech',
      ),
    );
    const bolt = fdAt.clone().add(v3(0, 0.002));
    frame.add(
      'steel',
      rod(bolt.clone().setZ(-0.05), bolt.clone().setZ(-0.0597), 0.0045, 12),
      BOLT,
    );
  }
  // The chain: round the big ring's front, back along the top to the
  // 17-tooth sprocket, down round the jockeys in an S, forward underneath
  const cog = pitchOf(17);
  const jockey = jockeyPitch;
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
  // Measured finely, so every pin is a pitch from the next; an even count,
  // so inner and outer links alternate right round
  chainCurve.arcLengthDivisions = 2000;
  const links = 2 * Math.round(chainCurve.getLength() / 0.0254);
  const plates: THREE.BufferGeometry[] = [];
  const rollers: THREE.BufferGeometry[] = [];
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
      // A plate lies between two pins, waisted between them
      const a = chainCurve.getPointAt(i / links);
      const b = chainCurve.getPointAt(((i + 1) % links) / links);
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      const outer = i % 2 === 0;
      const half = a.distanceTo(b) / 2;
      const r = outer ? 0.0043 : 0.004;
      const shape = new THREE.Shape();
      const rim: [number, number][] = [
        [half * 0.45, r * 0.72],
        [half, r],
        [half + r * 0.87, r * 0.5],
        [half + r * 0.87, -r * 0.5],
        [half, -r],
        [half * 0.45, -r * 0.72],
      ];
      [...rim, ...rim.map(([x, y]) => [-x, -y] as [number, number])].forEach(
        ([x, y], k) => (k ? shape.lineTo(x, y) : shape.moveTo(x, y)),
      );
      shape.closePath();
      for (const side of [1, -1])
        plates.push(
          new THREE.ExtrudeGeometry(shape, {
            depth: 0.0009,
            bevelEnabled: false,
          })
            .rotateZ(angle)
            .translate(
              (a.x + b.x) / 2,
              (a.y + b.y) / 2,
              chainZ + side * (outer ? 0.0041 : 0.003) - 0.00045,
            ),
        );
      rollers.push(
        rod(
          v3(a.x, a.y, chainZ - 0.005),
          v3(a.x, a.y, chainZ + 0.005),
          0.0024,
          7,
        ),
      );
    }
  frame.add(
    'steel',
    mergeGeometries(plates.map((g) => prepare(g)))!,
    srgb(0x6f7279),
  );
  if (rollers.length)
    frame.add(
      'steel',
      mergeGeometries(rollers.map((g) => prepare(g)))!,
      srgb(0x9a9da3),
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
    const body = eased(
      [
        [0.0, -0.097],
        [0.028, -0.097],
        [0.031, -0.1],
        [0.0366, -0.0955],
        [0.0366, -0.012],
        [0.0325, -0.003],
        [0.0325, 0.009],
        [0.0366, 0.018],
        [0.0366, 0.048],
        [0.0335, 0.064],
        [0.027, 0.0735],
        [0.0, 0.0735],
      ],
      0.0045,
    );
    // Bands crisp at the heights they are printed at, as fractions of the
    // profile's length
    const lengths = [0];
    for (let i = 1; i < body.length; i += 1)
      lengths.push(
        lengths[i - 1] +
          Math.hypot(body[i][0] - body[i - 1][0], body[i][1] - body[i - 1][1]),
      );
    const atHeight = (z: number) => {
      const i = body.findIndex(([r, h], n) => n > 0 && r > 0.03 && h > z);
      const f = (z - body[i - 1][1]) / (body[i][1] - body[i - 1][1]);
      return lerp(lengths[i - 1], lengths[i], f) / lengths[lengths.length - 1];
    };
    const prints = [-0.084, -0.03, -0.026, -0.022, 0.022, 0.026].map(atHeight);
    const bottle = revolve(body, {
      segments: 56,
      breaks: prints,
      colour: (v) =>
        (v > prints[0] && v < prints[1]) ||
        (v > prints[2] && v < prints[3]) ||
        (v > prints[4] && v < prints[5])
          ? accent
          : srgb(0xf2f1ec),
    });
    bottle.applyQuaternion(q).translate(centre.x, centre.y, 0);
    frame.add('bottle', bottle);
    // The lid, its rim ribbed for the hand, and the valve
    const cap = revolve(
      eased(
        [
          [0.0, 0.07],
          [0.0296, 0.07],
          [0.0296, 0.0845],
          [0.025, 0.0905],
          [0.0125, 0.094],
          [0.0108, 0.1045],
          [0.0125, 0.107],
          [0.0118, 0.113],
          [0.0045, 0.1165],
          [0.0, 0.1165],
        ],
        0.0014,
      ),
      { segments: 40 },
    );
    cap.applyQuaternion(q).translate(centre.x, centre.y, 0);
    frame.add('bottle', cap, srgb(0x1d1e22));
    // The cage, a carbon wrap: a plate bolted to the tube, a wing each side
    // rising round the bottle to clasp its waist, a lip under its base
    const toTube = into.clone().negate();
    const around = (a: number, s: number, r = 0.0384) =>
      centre
        .clone()
        .addScaledVector(toTube, Math.cos(a) * r)
        .add(v3(0, 0, Math.sin(a) * r))
        .addScaledVector(along, s);
    const wing = (points: [number, number][], wide: number, narrow: number) => {
      for (const side of [1, -1])
        frame.add(
          'black',
          sweep(
            points.map(([a, s]) => around(side * deg(a), s)),
            (t) =>
              rounded(lerp(wide, narrow, smooth(0, 1, t)), 0.0022, 0.001, 2),
            { caps: true, dome: 1, lateral: along },
          ),
          BLACK,
        );
    };
    wing(
      [
        [4, -0.03],
        [40, -0.022],
        [80, -0.004],
        [115, 0.004],
        [146, 0.003],
      ],
      0.02,
      0.0085,
    );
    wing(
      [
        [4, -0.06],
        [45, -0.066],
        [90, -0.08],
        [135, -0.088],
        [178, -0.09],
      ],
      0.018,
      0.008,
    );
    const spineAt = (s: number) => around(0, s, 0.0405);
    frame.add(
      'black',
      sweep(
        [spineAt(-0.095), spineAt(-0.03), spineAt(0.034)],
        (t) =>
          rounded(0.022 - 0.006 * Math.sin(Math.PI * t), 0.0036, 0.0014, 3),
        { caps: true, dome: 1, lateral: v3(0, 0, 1) },
      ),
      BLACK,
    );
    frame.add(
      'black',
      sweep(
        [
          spineAt(-0.092),
          around(0, -0.1025, 0.03),
          around(0, -0.1035, 0.0),
          around(180 * (Math.PI / 180), -0.1025, 0.03),
          around(Math.PI, -0.091, 0.0386),
        ],
        () => rounded(0.012, 0.0024, 0.001, 2),
        { caps: true, lateral: v3(0, 0, 1) },
      ),
      BLACK,
    );
    // Its two bolts, 64 mm apart, into the tube's bosses
    for (const s of [-0.046, 0.018]) {
      const head = spineAt(s).addScaledVector(toTube, -0.0034);
      frame.add(
        'steel',
        rod(head, head.clone().addScaledVector(toTube, 0.009), 0.0036, 12),
        BOLT,
      );
    }
  }

  frame.add('paint', moulding('frame', frameBody, 0.0035, paint, 'frame'));
  frame.add('paint', moulding('fork', forkBody, 0.003, paint, 'fork'));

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
    const parts = new Parts(tonesOf(spec));
    // A clipless road pedal (after an SPD-SL): a broad platform narrowing to
    // the hook the cleat's nose slides under, a steel wear plate across its
    // middle, the sprung claw behind
    const outline = (k: number) => {
      const shape = new THREE.Shape();
      shape.moveTo(-0.03 * k, -0.031 * k);
      shape.quadraticCurveTo(-0.036 * k, 0, -0.03 * k, 0.031 * k);
      shape.lineTo(0.008 * k, 0.03 * k);
      shape.quadraticCurveTo(0.022 * k, 0.028 * k, 0.034 * k, 0.016 * k);
      shape.quadraticCurveTo(0.044 * k, 0, 0.034 * k, -0.016 * k);
      shape.quadraticCurveTo(0.022 * k, -0.028 * k, 0.008 * k, -0.03 * k);
      shape.closePath();
      return shape;
    };
    const slab = (k: number, depth: number, y: number, bevel: number) =>
      new THREE.ExtrudeGeometry(outline(k), {
        depth,
        bevelEnabled: true,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: builtWithin() > 0 ? 1 : 3,
        curveSegments: builtWithin() > 0 ? 3 : 10,
      })
        .rotateX(-Math.PI / 2)
        .translate(0, y, 0);
    parts.add('black', slab(0.92, 0.004, 0.0008, 0.003));
    // (Its underside, never seen from the road)
    if (builtWithin() < 0.0015)
      parts.add('black', slab(0.7, 0.005, -0.0065, 0.003), srgb(0x2b2d32));
    parts.add(
      'steel',
      box(0.02, 0.0022, 0.048, 0.0009).translate(-0.002, 0.0084, 0),
      srgb(0xc4c7cc),
    );
    // The hook in front, the claw behind with its spring's bolt
    parts.add(
      'black',
      sweep(
        [
          v3(0.024, 0.0085, -0.013),
          v3(0.0335, 0.0105, 0),
          v3(0.024, 0.0085, 0.013),
        ],
        () => rounded(0.007, 0.0055, 0.002, 3),
        { caps: true, lateral: v3(0, 1, 0) },
      ),
    );
    parts.add(
      'alloy',
      sweep(
        [
          v3(-0.0245, 0.0095, -0.02),
          v3(-0.0275, 0.0105, 0),
          v3(-0.0245, 0.0095, 0.02),
        ],
        () => rounded(0.0075, 0.0085, 0.0024, 3),
        { caps: true, lateral: v3(0, 1, 0) },
      ),
    );
    parts.add(
      'steel',
      rod(v3(-0.031, 0.004, 0), v3(-0.0345, 0.004, 0), 0.0032, 10),
      BOLT,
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
      (m, g) =>
        budget(
          m !== 'rubber' ? 'wheel' : spec.tyre === 'gravel' ? 'gravel' : 'tyre',
          g,
        ),
      hardware,
      light,
    );
    group.position.copy(front ? frontAxle : rearAxle);
    object.add(group);
  });

  // Written with its drivetrain at -z, turned over here: facing +x, y up,
  // a rider's right hand is at +z, and a bike's chain is on the right. The
  // cranks are turned half round as well, so each arm stays on its pedal
  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const g = child.geometry as THREE.BufferGeometry;
    const cranks = child.name.startsWith('cranks');
    if (child.name.startsWith('pedal')) return;
    g.scale(cranks ? -1 : 1, cranks ? -1 : 1, -1);
    const index = g.getIndex()!.array;
    for (let i = 0; i < index.length; i += 3)
      [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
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
