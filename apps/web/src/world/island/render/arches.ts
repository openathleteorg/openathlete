import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

import { islandUniforms } from './shared';

/**
 * The arches over the road, as at a real race: inflatable. One round tube
 * of fabric up a leg, across a cut corner, along the beam and down the
 * other leg, standing in black ballast blocks, held by guy ropes, swaying
 * a little in the wind. Its words are printed on it sharp, each on its own
 * decal following the tube's curve: the beam's, the corners', the legs'.
 * What it marks shows in its colours, from afar:
 * - the top of a col (KOM): white with red polka dots;
 * - a sprint: green;
 * - the start: race yellow, night-blue lettering.
 */
export type ArchKind = 'kom' | 'sprint' | 'start';

interface ArchStyle {
  /** On the beam and the cut corners, both faces */
  label: string;
  /** Along the legs */
  side: string;
  fabric: string;
  ink: string;
  /** Behind the words, where the fabric is patterned */
  plate: string | null;
  dots: string | null;
  line: number;
}

const STYLE: Record<ArchKind, ArchStyle> = {
  kom: {
    label: 'KOM',
    side: 'MEILLEUR GRIMPEUR',
    fabric: '#f7f5ef',
    ink: '#d4202c',
    plate: '#f7f5ef',
    dots: '#dd2b35',
    line: 0xd4202c,
  },
  sprint: {
    label: 'SPRINT',
    side: 'OPENATHLETE',
    fabric: '#1c9e4e',
    ink: '#ffffff',
    plate: null,
    dots: null,
    line: 0xf6f4ee,
  },
  start: {
    label: 'START',
    side: 'OPENATHLETE',
    fabric: '#f6c512',
    ink: '#14205c',
    plate: null,
    dots: null,
    line: 0xf6f4ee,
  },
};

/** The tube's radius, m */
const RADIUS = 0.6;
/** The beam's centre line above the road, m */
const HEIGHT = 6.4;
/** How much of the legs and the beam the cut corners take, m */
const CORNER = 1.5;
/** The short bends where the straight pieces meet, m either side */
const BEND = 0.45;

/**
 * The tube's centre line: up the left leg, across the cut corner, along
 * the beam, the other corner, down the right leg, a short bend at each
 * joint. Its straight pieces, as [start, end] in metres along it
 */
function centreLine(half: number) {
  const v = (x: number, y: number) => new THREE.Vector2(x, y);
  const corners = [
    v(-half, 0),
    v(-half, HEIGHT - CORNER),
    v(-half + CORNER, HEIGHT),
    v(half - CORNER, HEIGHT),
    v(half, HEIGHT - CORNER),
    v(half, 0),
  ];
  const path = new THREE.CurvePath<THREE.Vector2>();
  const straights: [number, number][] = [];
  let from = corners[0];
  let s = 0;
  for (let i = 1; i < corners.length; i += 1) {
    const at = corners[i];
    const last = i === corners.length - 1;
    const into = at
      .clone()
      .sub(corners[i - 1])
      .normalize();
    const a = last ? at : at.clone().addScaledVector(into, -BEND);
    const line = new THREE.LineCurve(from, a);
    path.add(line);
    straights.push([s, s + line.getLength()]);
    s += line.getLength();
    if (last) break;
    const out = corners[i + 1].clone().sub(at).normalize();
    const b = at.clone().addScaledVector(out, BEND);
    const bend = new THREE.QuadraticBezierCurve(a, at, b);
    path.add(bend);
    s += bend.getLength();
    from = b;
  }
  return { path, straights };
}

/** The fabric sways: the higher, the more, each arch at its own phase */
const SWAY = /* glsl */ `
{
  float lift = clamp(transformed.y / 6.5, 0.0, 1.0);
  float phase = modelMatrix[3].x * 0.37 + modelMatrix[3].z * 0.21;
  float sway = sin(uArchTime * 1.3 + phase) * 0.6 + sin(uArchTime * 2.9 + phase * 1.7) * 0.4;
  transformed.z += sway * 0.07 * lift * lift;
  transformed.y += sin(uArchTime * 0.8 + phase) * 0.015 * lift;
}
`;

function swaying(material: THREE.MeshStandardMaterial, key: string) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uArchTime = islandUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uArchTime;',
      )
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${SWAY}`);
  };
  material.customProgramCacheKey = () => key;
  return material;
}

/** The fabric's own print: plain, or polka dots; u along, v round */
function fabricTexture(style: ArchStyle, length: number) {
  const perMetre = 96;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(length * perMetre);
  canvas.height = Math.round(2 * Math.PI * RADIUS * perMetre);
  const c = canvas.getContext('2d')!;
  c.fillStyle = style.fabric;
  c.fillRect(0, 0, canvas.width, canvas.height);
  if (style.dots) {
    c.fillStyle = style.dots;
    const step = 0.85 * perMetre;
    const rows = Math.max(1, Math.round(canvas.height / step));
    const dy = canvas.height / rows;
    for (let r = 0; r < rows; r += 1)
      for (let x = (r % 2) * step * 0.5; x < canvas.width + step; x += step) {
        c.beginPath();
        c.arc(x, (r + 0.5) * dy, step * 0.2, 0, Math.PI * 2);
        c.fill();
      }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.wrapT = THREE.RepeatWrapping;
  texture.flipY = false;
  return texture;
}

/**
 * A point on the tube's surface `s` m along it, `angle` round from the
 * arch's outside (towards the front, +z, at a quarter turn)
 */
function onTube(
  path: THREE.CurvePath<THREE.Vector2>,
  length: number,
  s: number,
  angle: number,
  radius: number,
  out: THREE.Vector3,
) {
  const t = Math.min(1, Math.max(0, s / length));
  const point = path.getPointAt(t);
  const tangent = path.getTangentAt(t);
  // In the arch's plane, square to the line: its outside
  const nx = -tangent.y;
  const ny = tangent.x;
  const cos = Math.cos(angle) * radius;
  return out.set(
    point.x + nx * cos,
    point.y + ny * cos,
    Math.sin(angle) * radius,
  );
}

/**
 * A strip of the tube's surface, from `s0` to `s1` m along it and from
 * angle `a0` to `a1` round it, `lift` m outside it; u along, v round
 */
function sweep(
  path: THREE.CurvePath<THREE.Vector2>,
  length: number,
  s0: number,
  s1: number,
  a0: number,
  a1: number,
  lift: number,
  step: number,
  round: number,
) {
  const along = Math.max(2, Math.ceil((s1 - s0) / step));
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const p = new THREE.Vector3();
  const centre = new THREE.Vector3();
  for (let i = 0; i <= along; i += 1) {
    const s = s0 + ((s1 - s0) * i) / along;
    onTube(path, length, s, 0, 0, centre);
    for (let j = 0; j <= round; j += 1) {
      onTube(path, length, s, a0 + ((a1 - a0) * j) / round, RADIUS + lift, p);
      positions.push(p.x, p.y, p.z);
      const n = p.clone().sub(centre).normalize();
      normals.push(n.x, n.y, n.z);
      uvs.push(i / along, j / round);
    }
  }
  for (let i = 0; i < along; i += 1)
    for (let j = 0; j < round; j += 1) {
      const a = i * (round + 1) + j;
      const b = a + round + 1;
      indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  // Facing out, whichever way the sweep turned: the first triangle,
  // (a, a + 1, b), against the surface's outward normal there
  const at = (k: number) =>
    new THREE.Vector3(
      positions[k * 3],
      positions[k * 3 + 1],
      positions[k * 3 + 2],
    );
  const a = at(0);
  const face = at(1)
    .sub(a)
    .cross(at(round + 1).sub(a))
    .dot(new THREE.Vector3(normals[0], normals[1], normals[2]));
  if (face < 0) {
    for (let k = 0; k < indices.length; k += 3)
      [indices[k + 1], indices[k + 2]] = [indices[k + 2], indices[k + 1]];
    geometry.setIndex(indices);
  }
  return geometry;
}

/**
 * A word printed on the tube, sharp: its own texture on a strip of the
 * surface, from `s0` to `s1` m along it and `spread` radians either side
 * of `angle`. Its letters' tops to the arch's outside. On the back the
 * line runs the other way under the reader's eyes: the word drawn half
 * round
 */
function decal(
  path: THREE.CurvePath<THREE.Vector2>,
  length: number,
  s0: number,
  s1: number,
  angle: number,
  spread: number,
  text: string,
  style: ArchStyle,
  back: boolean,
) {
  const perMetre = 256;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round((s1 - s0) * perMetre);
  canvas.height = Math.round(2 * spread * RADIUS * perMetre);
  const c = canvas.getContext('2d')!;
  c.clearRect(0, 0, canvas.width, canvas.height);
  if (back) {
    c.translate(canvas.width, canvas.height);
    c.rotate(Math.PI);
  }
  const size = canvas.height * 0.86;
  c.font = `900 ${size}px Geist, "Arial Black", "Helvetica Neue", Arial, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const measured = c.measureText(text).width;
  const squeeze = Math.min(1, (canvas.width * 0.9) / measured);
  if (style.plate) {
    const w = measured * squeeze + size * 0.7;
    const h = canvas.height * 0.94;
    c.fillStyle = style.plate;
    c.beginPath();
    c.roundRect((canvas.width - w) / 2, (canvas.height - h) / 2, w, h, h * 0.3);
    c.fill();
  }
  c.translate(canvas.width / 2, canvas.height / 2 + size * 0.05);
  c.scale(squeeze, 1);
  c.fillStyle = style.ink;
  c.fillText(text, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.flipY = false;
  // v = 0 at angle - spread: the arch's outside on the front, its inside
  // on the back, where the word is drawn half round
  const geometry = sweep(
    path,
    length,
    s0,
    s1,
    angle - spread,
    angle + spread,
    0.006,
    0.1,
    12,
  );
  const material = swaying(
    new THREE.MeshStandardMaterial({
      map: texture,
      transparent: true,
      roughness: 0.55,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    'arch-decal',
  );
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * An arch over a road `span` m wide, its middle at the origin on the road,
 * the road along its local z (the tube across along x)
 */
export function raceArch(span: number, kind: ArchKind): THREE.Group {
  const style = STYLE[kind];
  const group = new THREE.Group();
  group.name = `arch:${kind}`;
  const half = span / 2 + 0.9;
  const { path, straights } = centreLine(half);
  const length = path.getLength();
  const fabric = new THREE.Mesh(
    sweep(path, length, 0, length, 0, Math.PI * 2, 0, 0.1, 40),
    swaying(
      new THREE.MeshStandardMaterial({
        map: fabricTexture(style, length),
        roughness: 0.55,
      }),
      'arch-fabric',
    ),
  );
  fabric.castShadow = true;
  fabric.receiveShadow = true;
  group.add(fabric);

  // The words, on the front (+z) and the back: along the legs (clear of
  // the feet), on both cut corners and along the beam
  const [leftLeg, leftCorner, beam, rightCorner, rightLeg] = straights;
  const pieces: [number, number, string][] = [
    [leftLeg[0] + 1.2, leftLeg[1] - 0.1, style.side],
    [leftCorner[0], leftCorner[1], style.label],
    [beam[0] + 0.2, beam[1] - 0.2, style.label],
    [rightCorner[0], rightCorner[1], style.label],
    [rightLeg[0] + 0.1, rightLeg[1] - 1.2, style.side],
  ];
  for (const [s0, s1, text] of pieces) {
    group.add(
      decal(path, length, s0, s1, Math.PI / 2, 1.0, text, style, false),
    );
    group.add(
      decal(path, length, s0, s1, (Math.PI * 3) / 2, 1.0, text, style, true),
    );
  }

  const dark = new THREE.MeshStandardMaterial({
    color: 0x1d1f24,
    roughness: 0.8,
  });
  for (const side of [-1, 1]) {
    const x = side * half;
    // The foot: a black ballast block the leg stands in
    const foot = new THREE.Mesh(
      new RoundedBoxGeometry(1.7, 0.55, 1.5, 3, 0.16),
      dark,
    );
    foot.position.set(x, 0.27, 0);
    foot.castShadow = true;
    foot.receiveShadow = true;
    group.add(foot);
    // Guy ropes from high on the leg to pegs on the verge, fore and aft
    for (const fore of [-1, 1]) {
      const from = new THREE.Vector3(x, HEIGHT - CORNER - 0.6, fore * 0.5);
      const to = new THREE.Vector3(x + side * 1.6, 0.02, fore * 3.2);
      const rope = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012, 0.012, from.distanceTo(to), 4),
        dark,
      );
      rope.position.copy(from).add(to).multiplyScalar(0.5);
      rope.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        to.clone().sub(from).normalize(),
      );
      group.add(rope);
    }
  }
  // The line painted on the road under it
  const line = new THREE.Mesh(
    new THREE.PlaneGeometry(span - 0.6, 0.5),
    new THREE.MeshStandardMaterial({
      color: style.line,
      roughness: 0.8,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -6,
    }),
  );
  line.rotation.x = -Math.PI / 2;
  line.position.set(0, 0.09, 0);
  line.receiveShadow = true;
  group.add(line);
  return group;
}
