import * as THREE from 'three';

import { type Pace, unpaced } from '../../pace';
import { reduce } from '../../rider/detail';
import {
  BEARDS,
  FACES,
  HAIR_COLOURS,
  JERSEY_COLOURS,
  SKINS,
  riderSpecOf,
} from '../../rider/look';
import { ARMS, type Standing, bodyMeta, sexOf } from '../../rider/people';
import { buildRider } from '../../rider/rider';
import { rng } from '../../scene/random';
import { withoutFlares } from './atmosphere';
import type { ModelPart, NatureSet } from './kit';
import { islandUniforms } from './shared';

/**
 * The people by the road (the fans on the cols, the villagers) drawn as the
 * riders are: the same sculpted bodies, faces, hair and shading, on foot.
 * Each figure is a rider built once, stood up (see anatomy's standing),
 * then frozen: its skinned meshes baked to still ones, so hundreds are
 * drawn instanced, a draw per material and figure.
 *
 * The riders' materials paint the kit and the face from the rest pose's
 * coordinates: a baked figure keeps them as its `position`, and carries
 * where each point stands now as `posed`, which the shader draws.
 */

/** Figures: looks crossed with the ways of standing; 'flag' waves one */
const STANDS: Standing[] = ['cheer', 'clap', 'flag', 'wave', 'cheer', 'flag'];

/** The flags fans wave on the cols: France, Italy, Belgium, Spain, Basque Country */
const FLAGS: [number, number, number, 'v' | 'h'][] = [
  [0x1f3f9a, 0xf6f4ee, 0xd8323a, 'v'],
  [0x1f8a46, 0xf6f4ee, 0xd8323a, 'v'],
  [0x1c1d22, 0xf2c230, 0xd8323a, 'v'],
  [0xc8202b, 0xf2c230, 0xc8202b, 'h'],
];
const FIGURES = 12;

export const FAN_MODELS = Array.from({ length: FIGURES }, (_, i) => `Fan_${i}`);

/**
 * How each stand moves its raised (or clapping) arms: beats, rad/s; the
 * forearm and the whole arm swung side to side, the forearm thrown forward,
 * rad; and whether it jumps
 */
const MOVES: Record<
  Standing,
  { beat: number; fore: number; arm: number; pump: number; jump: number }
> = {
  watch: { beat: 1, fore: 0, arm: 0, pump: 0, jump: 0 },
  // Its arms swing inwards from the pose, up to the sky
  cheer: { beat: 9.4, fore: 0.06, arm: -0.24, pump: 0.18, jump: 1 },
  clap: { beat: 10, fore: 0.52, arm: 0, pump: 0, jump: 0 },
  wave: { beat: 7, fore: 0.4, arm: 0.1, pump: 0.08, jump: 0 },
  flag: { beat: 3.4, fore: 0.14, arm: 0.2, pump: 0.05, jump: 0 },
};

/** What a figure's shaders need to move it: its joints and its way */
interface FanUniforms {
  /** Left and right: where the joint is, and the arm's way (see ARMS) */
  uShoulders: { value: THREE.Vector4[] };
  uElbows: { value: THREE.Vector4[] };
  uNeck: { value: THREE.Vector3 };
  uHipY: { value: number };
  /** beat, fore, arm, pump */
  uMove: { value: THREE.Vector4 };
  uJump: { value: number };
}

/**
 * The fans' life, in the vertex shader, each on its own beat (from where
 * it stands). They shift their weight from foot to foot, look at the rider
 * and turn to follow them past, and liven up as they come near; hands clap
 * in bursts, raised arms wave from the shoulder down, a flag with its pole,
 * the cloth rippling; the cheering ones jump, knees bent before and after.
 * `limb`: how much each point is of a forearm and of an arm (+ the left's,
 * − the right's), of the head, and how free it is on a flag. Both the
 * figure and its shadow move
 */
const FAN_MOTION = /* glsl */ `
attribute vec3 posed;
attribute vec4 limb;
uniform float uFanTime;
uniform vec3 uFocus;
uniform vec4 uShoulders[2];
uniform vec4 uElbows[2];
uniform vec3 uNeck;
uniform float uHipY;
uniform vec4 uMove;
uniform float uJump;

void fanTurn(inout vec2 p, inout vec2 n, float a) {
  mat2 m = mat2(cos(a), sin(a), -sin(a), cos(a));
  p = m * p;
  n = m * n;
}

void fanMove(inout vec3 p, inout vec3 n) {
  #ifdef USE_INSTANCING
  mat4 stood = instanceMatrix;
  #else
  mat4 stood = mat4(1.0);
  #endif
  float seed = fract(sin(dot(stood[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
  float other = fract(seed * 57.31);
  float t = uFanTime * mix(0.88, 1.14, other) + seed * 40.0;
  vec3 to = (uFocus - stood[3].xyz) * mat3(stood);
  float away = distance(uFocus.xz, stood[3].xz);
  float near = 1.0 - smoothstep(14.0, 50.0, away);
  float keen = mix(0.6, 1.0, near);

  float side = limb.x + limb.y >= 0.0 ? 1.0 : -1.0;
  vec4 shoulder = side > 0.0 ? uShoulders[0] : uShoulders[1];
  vec4 elbow = side > 0.0 ? uElbows[0] : uElbows[1];
  float fore = abs(limb.x);
  float arm = abs(limb.y);
  float beat = t * uMove.x + (other > 0.5 && side < 0.0 ? 3.14159 : 0.0);
  float up = max(0.0, elbow.w);
  float out_ = sign(shoulder.x);

  // The forearm about the elbow, then the arm about the shoulder, a little
  // ahead of it
  vec3 d = p - elbow.xyz;
  float wave = sin(beat - 0.7) * uMove.y * keen * up;
  float pump = (0.5 - 0.5 * cos(beat - 0.5)) * uMove.w * keen * up;
  fanTurn(d.xy, n.xy, wave * fore);
  fanTurn(d.zy, n.zy, -pump * fore);
  // Clapping: quick to part, stopped short as they meet; a rest between
  // two rounds, hands apart
  float rest = smoothstep(0.55, 0.8, sin(t * 0.5 + seed * 9.0)) * (1.0 - 0.7 * near);
  float open = mix(abs(sin(beat)), 0.6, rest) * uMove.y * keen - 0.1;
  fanTurn(d.xz, n.xz, -open * out_ * fore * max(0.0, -elbow.w));
  p = elbow.xyz + d;
  d = p - shoulder.xyz;
  // (Swung more outwards: never across the face)
  fanTurn(d.xy, n.xy, (sin(beat) - 0.7 * out_) * uMove.z * keen * up * arm);
  fanTurn(d.zy, n.zy, -(0.5 - 0.5 * cos(beat)) * uMove.w * 0.3 * keen * up * arm);
  p = shoulder.xyz + d;

  // The head to the rider, the chest part of the way
  float yaw = clamp(atan(to.x, to.z), -1.25, 1.25) * near;
  yaw += 0.18 * sin(t * 0.45) * (1.0 - near);
  float bow = 0.05 * sin(t * 1.1 + seed) - 0.05 * near;
  d = p - uNeck;
  fanTurn(d.zy, n.zy, bow * limb.z);
  fanTurn(d.zx, n.zx, yaw * 0.62 * limb.z);
  p = uNeck + d;

  // Points of an arm go with its shoulder, whatever their height
  float h = mix(p.y, shoulder.y, arm * step(limb.w, 0.0) + step(1e-5, limb.w));
  h = max(h, limb.z * uNeck.y);
  float chest = smoothstep(uHipY, uHipY + 0.4, h);
  fanTurn(p.zx, n.zx, (yaw * 0.38 + 0.05 * sin(t * 1.3)) * chest);

  // The weight from a foot to the other, the shoulders lagging behind
  float legs = clamp((h - 0.09) / (uHipY - 0.09), 0.0, 1.0);
  float lean = sin(t * 0.8) * 0.032 + sin(t * 2.1 + seed * 6.0) * 0.006;
  p.x += lean * (legs - 0.45 * chest);
  // Jumps, one and a half a second: down on the knees, up, and down again.
  // In bursts far from the rider, on the spot as they pass
  float will = uJump * max(near, smoothstep(0.1, 0.5, sin(t * 0.4 + seed * 6.0)) * 0.7);
  float c = fract(t * 1.5);
  float air = clamp((c - 0.35) / 0.45, 0.0, 1.0);
  float ground = clamp(fract(c + 0.2) / 0.55, 0.0, 1.0);
  float dip = 0.075 * sin(3.14159 * ground) * will;
  // The others only give a little at the knees, with their beat
  dip += (1.0 - uJump) * 0.008 * keen * (0.5 + 0.5 * sin(t * 4.7));
  float knee = 1.0 - sqrt((2.0 * legs - 1.0) * (2.0 * legs - 1.0) + 0.03);
  p.y += 0.42 * air * (1.0 - air) * will - dip * legs;
  p.z += dip * (1.7 * max(0.0, knee) - 0.4 * legs + 0.5 * chest);

  // The cloth: rippling and dropping more towards its free end
  p.z += sin(t * 6.4 - limb.w * 7.0) * 0.08 * limb.w;
  p.y += (sin(t * 5.1 - limb.w * 5.0) * 0.035 - 0.05) * limb.w;
}
`;

/** The figure's moves, in a shader about to be compiled */
function moved(
  shader: THREE.WebGLProgramParametersWithUniforms,
  figure: FanUniforms,
) {
  Object.assign(shader.uniforms, figure);
  shader.uniforms.uFanTime = islandUniforms.uTime;
  shader.uniforms.uFocus = islandUniforms.uFocus;
}

/** Draws a material's points where the figure stands, not at rest */
function posed<M extends THREE.Material>(material: M, figure: FanUniforms): M {
  // Once: a material the figure's two hands, feet or eyes share is met twice
  if (material.userData.posed) return material;
  material.userData.posed = true;
  const base = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    base.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nattribute vec3 posedNormal;${FAN_MOTION}`,
      )
      .replace(
        '#include <defaultnormal_vertex>',
        `vec3 fanAt = posed;
objectNormal = posedNormal;
fanMove(fanAt, objectNormal);
#include <defaultnormal_vertex>`,
      )
      .replace(
        '#include <project_vertex>',
        'transformed += fanAt - position;\n#include <project_vertex>',
      );
    moved(shader, figure);
    // Small and far, their glossy parts are a pixel wide
    withoutFlares(shader);
  };
  material.customProgramCacheKey = () => `${key}|posed`;
  return material;
}

/** The shadow of a posed figure */
function posedDepth(figure: FanUniforms): THREE.MeshDepthMaterial {
  const depth = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
  });
  depth.onBeforeCompile = (shader) => {
    moved(shader, figure);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>${FAN_MOTION}`)
      .replace(
        '#include <project_vertex>',
        `transformed = posed;
vec3 fanNormal = vec3(0.0);
fanMove(transformed, fanNormal);
#include <project_vertex>`,
      );
  };
  depth.customProgramCacheKey = () => 'fan-depth';
  return depth;
}

/** Their tops: the riders' colours and everyday ones, each its own */
const TOPS = [
  0xe63946, 0x2a9d8f, 0xf4d35e, 0x3a6ea5, 0xf6f4ee, 0xf28c28, 0x16171c,
  0x4cffa9, 0xd078f7, 0x8a9bb0, 0x2f7fe0, 0xc9b994,
] as const;

/** Cut to tell the figures apart from the road */
const HAIRS_WORN = {
  f: ['long', 'ponytail', 'bun', 'long'],
  m: ['short', 'messy', 'curly', 'short', 'buzz'],
} as const;

/** A figure's look: casual colours on the riders' sculpture */
function lookFor(index: number) {
  const random = rng(5100 + index * 31);
  const one = <T>(values: readonly T[]) =>
    values[Math.floor(random() * values.length)];
  const face = FACES[index % FACES.length];
  const woman = sexOf(face) === 'f';
  // Each in turn: a crowd of one cut is what chance gives a dozen
  const worn = HAIRS_WORN[woman ? 'f' : 'm'];
  const hair = worn[(index + Math.floor(index / 6)) % worn.length];
  const spec = riderSpecOf({
    skin: SKINS[(index * 5) % SKINS.length],
    face,
    hair: 'short',
    // Fair hair on the fairer skins, as on the road
    hairColour: one(
      HAIR_COLOURS.slice(0, (index * 5) % SKINS.length < 3 ? 6 : 2),
    ),
    beard: woman ? 'none' : one(BEARDS),
    jersey: JERSEY_COLOURS[0],
    design: random() < 0.6 ? 'plain' : 'band',
    helmet: 0xf4f4f0,
    bike: 0x13205f,
    helmetStyle: 'road',
    frame: 'aero',
    wheels: 'deep',
  });
  // On foot: no helmet, sunglasses now and then, everyday shorts
  return {
    ...spec,
    hair: { ...spec.hair, style: hair },
    helmet: { ...spec.helmet, style: 'none' as const },
    jersey: { ...spec.jersey, primary: TOPS[index % TOPS.length] },
    glasses:
      random() < 0.3
        ? { ...spec.glasses, style: 'wrap' as const, lens: 0x1c1d22 }
        : { ...spec.glasses, style: 'none' as const },
    shorts: {
      ...spec.shorts,
      style: 'shorts' as const,
      colour: [0x2f4a6e, 0x3d3d3d, 0x6b5b45, 0xc9b994][index % 4],
    },
    socks: { ...spec.socks, length: 'low' as const },
    // Bare hands
    gloves: null,
  };
}

/** A flag on its pole, held at `hand`, the cloth out to the side `side` */
function flagGeometry(
  hand: THREE.Vector3,
  side: number,
  colours: (typeof FLAGS)[number],
): THREE.BufferGeometry {
  const positions: number[] = [];
  const colour: number[] = [];
  const cloths: number[] = [];
  const push = (p: number[], c: THREE.Color, cloth: number) => {
    positions.push(...p);
    colour.push(c.r, c.g, c.b);
    cloths.push(cloth);
  };
  // The pole: a thin square shaft from below the fist to well above it
  const pole = new THREE.Color(0x8a6a48);
  const r = 0.012;
  const y0 = hand.y - 0.07;
  const y1 = hand.y + 1.1;
  const corners = [
    [r, r],
    [-r, r],
    [-r, -r],
    [r, -r],
  ];
  for (let c = 0; c < 4; c += 1) {
    const [ax, az] = corners[c];
    const [bx, bz] = corners[(c + 1) % 4];
    const quad = [
      [hand.x + ax, y0, hand.z + az],
      [hand.x + bx, y0, hand.z + bz],
      [hand.x + bx, y1, hand.z + bz],
      [hand.x + ax, y1, hand.z + az],
    ];
    for (const i of [0, 1, 2, 0, 2, 3]) push(quad[i], pole, 0);
  }
  // The cloth: three bands, a grid so it can ripple
  const [c0, c1, c2, way] = colours;
  const bands = [c0, c1, c2].map((hex) => new THREE.Color(hex));
  const width = 0.9;
  const height = 0.6;
  const columns = 9;
  const rows = 3;
  for (let i = 0; i < columns; i += 1)
    for (let j = 0; j < rows; j += 1) {
      const u0 = i / columns;
      const u1 = (i + 1) / columns;
      const v0 = j / rows;
      const v1 = (j + 1) / rows;
      const band =
        way === 'v'
          ? bands[Math.floor(u0 * 3 + 1e-6)]
          : bands[j === 1 ? 1 : j === 0 ? 2 : 0];
      const at = (u: number, v: number) => [
        hand.x + side * u * width,
        y1 - 0.02 - v * height,
        hand.z,
      ];
      const quad = [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
      const free = [u0, u1, u1, u0];
      for (const k of [0, 1, 2, 0, 2, 3]) push(quad[k], band, free[k]);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
  // Held in the left hand, moved with it
  geometry.setAttribute(
    'limb',
    new THREE.Float32BufferAttribute(
      cloths.flatMap((cloth) => [1, 1, 0, cloth]),
      4,
    ),
  );
  geometry.computeVertexNormals();
  return geometry;
}

/** The figure's flag material: plain colours, both faces */
const flagMaterial = () =>
  new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85,
    side: THREE.DoubleSide,
  });

/** The baked figure: its parts near, and the same far, reduced to a few hundred triangles */
interface Baked {
  near: ModelPart[];
  far: ModelPart[];
}

/**
 * Gives a normal to the vertices that have none. A vertex whose every
 * triangle is flat (a reduced mesh has a few) is left without one when
 * the normals are worked out again from the posed points: it would be lit
 * by nothing a number can say, and the bloom makes a flare of that pixel.
 * It takes its own, from before the pose
 */
export function mendNormals(
  normals: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  own?: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
) {
  for (let v = 0; v < normals.count; v += 1) {
    const length = Math.hypot(
      normals.getX(v),
      normals.getY(v),
      normals.getZ(v),
    );
    if (length > 0.5) continue;
    if (own && Math.hypot(own.getX(v), own.getY(v), own.getZ(v)) > 0.5)
      normals.setXYZ(v, own.getX(v), own.getY(v), own.getZ(v));
    else normals.setXYZ(v, 0, 1, 0);
  }
}

/**
 * The figures' riders, for building ahead and off the page (see
 * prewarm.ts): baking them here then finds their meshes made
 */
export const fanSpecs = () =>
  FAN_MODELS.map((_, i) => lookFor(i) as Parameters<typeof buildRider>[0]);

/** Never simplified close by: light already, and cut along their maps */
const WHOLE = new Set(['hair', 'fringe', 'beard']);

/** One figure, baked: its parts, a geometry and a material each */
async function bakeFigure(index: number): Promise<Baked> {
  const spec = lookFor(index);
  const rider = buildRider(spec as Parameters<typeof buildRider>[0], 'game');
  await rider.ready;
  const stand = STANDS[index % STANDS.length];
  rider.stand(stand);
  rider.object.updateMatrixWorld(true);
  const near: ModelPart[] = [];
  const far: ModelPart[] = [];
  const point = new THREE.Vector3();
  const tip = new THREE.Vector3();
  const rest = new THREE.Vector3();
  // Turned to face +z, as the island's figures do (they face the road)
  const turn = new THREE.Matrix4().makeRotationY(-Math.PI / 2);
  const joint = (name: string) =>
    new THREE.Vector3()
      .setFromMatrixPosition(rider.object.getObjectByName(name)!.matrixWorld)
      .applyMatrix4(turn);
  const jointsOf = (name: string) =>
    (['L', 'R'] as const).map((side, i) => {
      const { x, y, z } = joint(name + side);
      const way = { up: 1, clap: -1, down: 0 }[ARMS[stand][i]];
      return new THREE.Vector4(x, y, z, way);
    });
  const { beat, fore, arm, pump, jump } = MOVES[stand];
  const figure: FanUniforms = {
    uShoulders: { value: jointsOf('upper') },
    uElbows: { value: jointsOf('fore') },
    uNeck: { value: joint('neck') },
    uHipY: { value: joint('thighL').y },
    uMove: { value: new THREE.Vector4(beat, fore, arm, pump) },
    uJump: { value: jump },
  };
  const depth = posedDepth(figure);
  /** What of the figure each point is, by its bones (see FAN_MOTION) */
  const limbsOf = ({ geometry, skeleton }: THREE.SkinnedMesh) => {
    const index = geometry.getAttribute('skinIndex');
    const weight = geometry.getAttribute('skinWeight');
    const out = new Float32Array(index.count * 4);
    const own = skeleton.bones.map(({ name }) => {
      const side = name.endsWith('L') ? 1 : -1;
      if (/^(fore|twist|hand)/.test(name)) return [side, side, 0];
      if (name.startsWith('upper')) return [0, side, 0];
      return [0, 0, name === 'head' ? 1 : name === 'neck' ? 0.5 : 0];
    });
    for (let v = 0; v < index.count; v += 1)
      for (let k = 0; k < 4; k += 1) {
        const w = weight.getComponent(v, k);
        if (w === 0) continue;
        const limb = own[index.getComponent(v, k)];
        for (let i = 0; i < 3; i += 1) out[v * 4 + i] += w * limb[i];
      }
    return new THREE.BufferAttribute(out, 4);
  };
  const finish = (geometry: THREE.BufferGeometry) => {
    // Bounds where it stands, for the shadows' and the culling's sake
    geometry.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(0, 1.1, 0),
      1.6,
    );
    geometry.boundingBox = new THREE.Box3(
      new THREE.Vector3(-1.2, 0, -0.8),
      new THREE.Vector3(1.2, 3.2, 0.8),
    );
  };
  rider.object.traverse((child) => {
    if (!(child instanceof THREE.Mesh) || !child.visible) return;
    const source = child.geometry as THREE.BufferGeometry;
    const count = source.getAttribute('position').count;
    const placed = new Float32Array(count * 3);
    const world = turn.clone().multiply(child.matrixWorld);
    for (let v = 0; v < count; v += 1) {
      child.getVertexPosition(v, point);
      point.applyMatrix4(world);
      placed.set([point.x, point.y, point.z], v * 3);
    }
    // Normals where it stands: its own, turned as its points are (worked
    // out again, they would split along the maps' seams)
    const own = source.getAttribute('normal');
    const turned = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    for (let v = 0; v < count; v += 1) {
      child.getVertexPosition(v, point);
      tip.fromBufferAttribute(own, v).multiplyScalar(0.01);
      tip.add(rest.fromBufferAttribute(source.getAttribute('position'), v));
      if (child instanceof THREE.SkinnedMesh) child.applyBoneTransform(v, tip);
      tip.sub(point).transformDirection(world);
      turned.setXYZ(v, tip.x, tip.y, tip.z);
    }
    mendNormals(turned, own);
    const geometry = source.clone();
    geometry.deleteAttribute('skinIndex');
    geometry.deleteAttribute('skinWeight');
    geometry.setAttribute('posed', new THREE.BufferAttribute(placed, 3));
    geometry.setAttribute('posedNormal', turned);
    // What is not skinned is worn on the head, or a shoe
    const worn = new Float32Array(count * 4);
    if (placed[1] > 1) for (let v = 0; v < count; v += 1) worn[v * 4 + 2] = 1;
    geometry.setAttribute(
      'limb',
      child instanceof THREE.SkinnedMesh
        ? limbsOf(child)
        : new THREE.BufferAttribute(worn, 4),
    );
    finish(geometry);
    const materials = Array.isArray(child.material)
      ? child.material
      : [child.material];
    // Far off, the eyes and the glasses are a pixel: left out
    const small = child.name === 'eye' || child.name.startsWith('glasses');
    const reduced = small
      ? null
      : reduce(geometry, {
          triangles: Math.max(16, Math.round(triangles(geometry) * 0.06)),
          error: 0.05,
          sloppy: true,
        });
    // Close by, simplified carefully down towards a third (as far as the
    // posed shape allows): a col's crowd of whole figures, each as costly
    // as a rider, was two million triangles
    // The body, the head and the hair are light and mapped: left whole
    const close =
      small || child instanceof THREE.SkinnedMesh || WHOLE.has(child.name)
        ? geometry
        : reduce(geometry, {
            triangles: Math.max(32, Math.round(triangles(geometry) * 0.3)),
            error: 0.01,
          });
    for (const m of materials) {
      const material = posed(m as THREE.Material, figure);
      material.userData.depth = depth;
      near.push({ geometry: close, material });
      if (reduced) far.push({ geometry: reduced, material });
    }
  });
  if (stand === 'flag') {
    // In the raised (left) hand, the cloth flying outwards
    const hand = rider.object.getObjectByName('handL');
    if (hand) {
      const at = new THREE.Vector3(...bodyMeta(sexOf(spec.face)).fist)
        .applyMatrix4(hand.matrixWorld)
        .applyMatrix4(turn);
      const geometry = flagGeometry(
        at,
        Math.sign(at.x) || 1,
        FLAGS[index % FLAGS.length],
      );
      geometry.setAttribute('posed', geometry.getAttribute('position'));
      geometry.setAttribute('posedNormal', geometry.getAttribute('normal'));
      finish(geometry);
      const material = posed(flagMaterial(), figure);
      material.userData.depth = depth;
      near.push({ geometry, material });
      far.push({ geometry, material });
    }
  }
  return { near, far };
}

const triangles = (g: THREE.BufferGeometry) =>
  (g.index ? g.index.count : g.getAttribute('position').count) / 3;

/**
 * The figures: whole close by, reduced to a few hundred triangles in the
 * distance, where a face is a few pixels
 */
export async function fanSet(pace: Pace = unpaced): Promise<NatureSet> {
  const set: NatureSet = new Map();
  for (let i = 0; i < FIGURES; i += 1) {
    await pace();
    const { near, far } = await bakeFigure(i);
    set.set(FAN_MODELS[i], {
      name: FAN_MODELS[i],
      near,
      mid: far,
      far,
    });
  }
  return set;
}
