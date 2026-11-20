import * as THREE from 'three';

import { islandUniforms } from './shared';

/**
 * The arches over the road, as at a real race: inflatable. One fat tube of
 * printed fabric up a leg, round a soft corner, across the road and down
 * the other leg, pinched at the seams between its chambers, its feet held
 * by ballast bags and guy ropes, swaying a little in the wind. What it
 * marks shows in its colours, from afar:
 * - the top of a col (KOM): white with red polka dots;
 * - a sprint: green, white chevrons;
 * - the start: race yellow, night-blue lettering.
 */
export type ArchKind = 'kom' | 'sprint' | 'start';

const STYLE: Record<
  ArchKind,
  {
    /** On the beam, both faces */
    label: string;
    /** Up the legs */
    side: string;
    fabric: string;
    ink: string;
    pattern: 'dots' | 'chevrons' | 'none';
    patternColour: string;
    /** The ballast bags and the line on the road */
    base: number;
    line: number;
  }
> = {
  kom: {
    label: 'KOM',
    side: 'MEILLEUR GRIMPEUR',
    fabric: '#fbf9f4',
    ink: '#d4202c',
    pattern: 'dots',
    patternColour: '#e2343f',
    base: 0x2a2a30,
    line: 0xd4202c,
  },
  sprint: {
    label: 'SPRINT',
    side: 'OPENATHLETE',
    fabric: '#1fae55',
    ink: '#ffffff',
    pattern: 'chevrons',
    patternColour: '#3cc96f',
    base: 0x23262c,
    line: 0xf6f4ee,
  },
  start: {
    label: 'START',
    side: 'OPENATHLETE',
    fabric: '#f7c815',
    ink: '#13205f',
    pattern: 'none',
    patternColour: '#f7c815',
    base: 0x23262c,
    line: 0xf6f4ee,
  },
};

/** The tube's centre line: up the left leg, across, down the right one */
function centreLine(half: number, height: number, corner: number) {
  const path = new THREE.CurvePath<THREE.Vector2>();
  const v = (x: number, y: number) => new THREE.Vector2(x, y);
  path.add(new THREE.LineCurve(v(-half, 0), v(-half, height - corner)));
  path.add(
    new THREE.QuadraticBezierCurve(
      v(-half, height - corner),
      v(-half, height),
      v(-half + corner, height),
    ),
  );
  path.add(
    new THREE.LineCurve(v(-half + corner, height), v(half - corner, height)),
  );
  path.add(
    new THREE.QuadraticBezierCurve(
      v(half - corner, height),
      v(half, height),
      v(half, height - corner),
    ),
  );
  path.add(new THREE.LineCurve(v(half, height - corner), v(half, 0)));
  return path;
}

/** Metres of tube between two seams */
const CHAMBER = 1.6;

/**
 * The printed fabric, unrolled: u along the tube (from the left foot), v
 * round it from its inner side; the front faces +z at v = 0.25, the back
 * at v = 0.75
 */
function fabricTexture(
  kind: ArchKind,
  length: number,
  around: number,
  legLength: number,
) {
  const style = STYLE[kind];
  const width = 4096;
  const height = Math.round((width / length) * around);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext('2d')!;
  const perMetre = width / length;
  c.fillStyle = style.fabric;
  c.fillRect(0, 0, width, height);
  // The pattern all over
  c.fillStyle = style.patternColour;
  if (style.pattern === 'dots') {
    const step = 0.55 * perMetre;
    for (let y = 0, row = 0; y < height + step; y += step * 0.86, row += 1)
      for (let x = (row % 2) * step * 0.5; x < width + step; x += step) {
        c.beginPath();
        c.arc(x, y, step * 0.2, 0, Math.PI * 2);
        c.fill();
      }
  } else if (style.pattern === 'chevrons') {
    const step = 0.9 * perMetre;
    c.globalAlpha = 0.8;
    for (let x = -step; x < width + step; x += step) {
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x + step * 0.35, 0);
      c.lineTo(x + step * 0.75, height / 2);
      c.lineTo(x + step * 0.35, height);
      c.lineTo(x, height);
      c.lineTo(x + step * 0.4, height / 2);
      c.closePath();
      c.fill();
    }
    c.globalAlpha = 1;
  }
  // A plate under each word, so it reads over the pattern
  const plate = (x: number, y: number, w: number, h: number) => {
    c.fillStyle = style.fabric;
    c.beginPath();
    c.roundRect(x - w / 2, y - h / 2, w, h, h * 0.3);
    c.fill();
  };
  const word = (
    text: string,
    x: number,
    y: number,
    size: number,
    maxWidth: number,
    turn: number,
  ) => {
    c.save();
    c.translate(x, y);
    c.rotate(turn);
    c.font = `900 ${size}px Fredoka, Geist, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const w = c.measureText(text).width;
    const squeeze = Math.min(1, maxWidth / w);
    if (style.pattern !== 'none')
      plate(0, 0, w * squeeze + size * 0.6, size * 1.15);
    c.scale(squeeze, 1);
    c.fillStyle = style.ink;
    c.fillText(text, 0, size * 0.04);
    c.restore();
  };
  // The words run along the tube, their tops to the arch's outside: up
  // the left leg, across, down the right one. Seen from behind, u runs
  // the other way and the outside is up the canvas: turned half round
  const size = Math.min(height * 0.3, 0.95 * perMetre);
  const legSize = size * 0.6;
  const beam = (length - 2 * legLength) * perMetre;
  for (const [y, turn] of [
    [height * 0.25, 0],
    [height * 0.75, Math.PI],
  ] as const) {
    word(style.label, width / 2, y, size, beam * 0.8, turn);
    for (const x of [
      legLength * 0.5 * perMetre,
      width - legLength * 0.5 * perMetre,
    ])
      word(style.side, x, y, legSize, legLength * 0.8 * perMetre, turn);
  }
  // The seams between the chambers, and the two along the sides
  c.strokeStyle = 'rgba(0, 0, 0, 0.16)';
  c.lineWidth = Math.max(2, perMetre * 0.03);
  for (let s = CHAMBER; s < length; s += CHAMBER) {
    c.beginPath();
    c.moveTo(s * perMetre, 0);
    c.lineTo(s * perMetre, height);
    c.stroke();
  }
  for (const y of [0, height / 2]) {
    c.beginPath();
    c.moveTo(0, y);
    c.lineTo(width, y);
    c.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.wrapT = THREE.RepeatWrapping;
  // The canvas's rows are v as laid out above, not turned upside down
  texture.flipY = false;
  return texture;
}

/** The fabric sways: the higher, the more, each arch at its own phase */
const SWAY = /* glsl */ `
{
  vec4 placed = modelMatrix * vec4(transformed, 1.0);
  float lift = clamp(transformed.y / 6.5, 0.0, 1.0);
  float phase = modelMatrix[3].x * 0.37 + modelMatrix[3].z * 0.21;
  float sway = sin(uArchTime * 1.3 + phase) * 0.6 + sin(uArchTime * 2.9 + phase * 1.7) * 0.4;
  transformed.z += sway * 0.07 * lift * lift;
  transformed.y += sin(uArchTime * 0.8 + phase) * 0.015 * lift;
}
`;

function fabricMaterial(map: THREE.Texture) {
  const material = new THREE.MeshStandardMaterial({
    map,
    roughness: 0.5,
    metalness: 0,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uArchTime = islandUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uArchTime;',
      )
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${SWAY}`);
  };
  material.customProgramCacheKey = () => 'arch-fabric';
  return material;
}

/**
 * The tube: a rounded square section (wider across the road than deep)
 * swept along the centre line, puffed between the seams
 */
function tube(path: THREE.CurvePath<THREE.Vector2>, legLength: number) {
  const length = path.getLength();
  const along = Math.ceil(length / 0.12);
  const round = 28;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const point = new THREE.Vector2();
  const tangent = new THREE.Vector2();
  for (let i = 0; i <= along; i += 1) {
    const t = i / along;
    path.getPointAt(t, point);
    path.getTangentAt(t, tangent);
    const s = t * length;
    // Thicker across the beam than up the legs
    const beam =
      THREE.MathUtils.smoothstep(s, legLength - 1, legLength + 1) *
      THREE.MathUtils.smoothstep(length - s, legLength - 1, legLength + 1);
    const a = 0.6 + 0.16 * beam;
    const b = 0.5;
    // Pinched at the seams, puffed between
    const seam = Math.abs(((s + CHAMBER / 2) % CHAMBER) - CHAMBER / 2);
    const puff = 1 - 0.07 * Math.exp(-((seam / 0.12) ** 2));
    // In the arch's plane, square to the line, towards its inside
    const nx = -tangent.y;
    const ny = tangent.x;
    for (let j = 0; j <= round; j += 1) {
      const v = j / round;
      const angle = v * Math.PI * 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      // A superellipse: flat-ish faces, round edges
      const fx = Math.sign(cos) * Math.abs(cos) ** 0.6;
      const fz = Math.sign(sin) * Math.abs(sin) ** 0.6;
      positions.push(
        point.x + nx * fx * a * puff,
        point.y + ny * fx * a * puff,
        fz * b * puff,
      );
      uvs.push(t, v);
    }
  }
  for (let i = 0; i < along; i += 1)
    for (let j = 0; j < round; j += 1) {
      const p = i * (round + 1) + j;
      const q = p + round + 1;
      indices.push(p, q, p + 1, q, q + 1, p + 1);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  // Facing out: flip if the sweep turned it inside out
  const normals = geometry.getAttribute('normal');
  const first = new THREE.Vector3().fromBufferAttribute(
    normals,
    Math.floor(round / 4),
  );
  if (first.z < 0) {
    for (let k = 0; k < indices.length; k += 3)
      [indices[k + 1], indices[k + 2]] = [indices[k + 2], indices[k + 1]];
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
  }
  return { geometry, length, around: 2 * Math.PI * 0.56 };
}

/**
 * An arch over a road `span` m wide, its middle at the origin on the road,
 * the road along its local z (the tube across along x)
 */
export function raceArch(span: number, kind: ArchKind): THREE.Group {
  const style = STYLE[kind];
  const group = new THREE.Group();
  group.name = `arch:${kind}`;
  const half = span / 2 + 0.7;
  const height = 6.4;
  const corner = 1.5;
  const path = centreLine(half, height, corner);
  const legLength = height - corner + corner * 0.8;
  const { geometry, length, around } = tube(path, legLength);
  const fabric = new THREE.Mesh(
    geometry,
    fabricMaterial(fabricTexture(kind, length, around, legLength)),
  );
  fabric.castShadow = true;
  fabric.receiveShadow = true;
  group.add(fabric);

  const dark = new THREE.MeshStandardMaterial({
    color: style.base,
    roughness: 0.85,
  });
  for (const side of [-1, 1]) {
    const x = side * half;
    // The ballast bag the foot stands in: a squat, soft block
    const bag = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.42, 0.9, 6, 12),
      dark,
    );
    bag.rotation.z = Math.PI / 2;
    bag.scale.set(0.75, 1, 1.25);
    bag.position.set(x, 0.3, 0);
    bag.castShadow = true;
    bag.receiveShadow = true;
    group.add(bag);
    // Guy ropes from the top of the leg to pegs on the verge, fore and aft
    for (const fore of [-1, 1]) {
      const from = new THREE.Vector3(x, height - 0.9, fore * 0.45);
      const to = new THREE.Vector3(x + side * 1.6, 0.02, fore * 3.2);
      const rope = new THREE.Mesh(
        new THREE.CylinderGeometry(0.015, 0.015, from.distanceTo(to), 4),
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
