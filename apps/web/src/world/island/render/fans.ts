import * as THREE from 'three';

import { type Pace, unpaced } from '../../pace';
import { type Standing } from '../../rider/anatomy';
import { reduce } from '../../rider/detail';
import {
  BEARDS,
  FACES,
  HAIRS,
  HAIR_COLOURS,
  JERSEY_COLOURS,
  SKINS,
  riderSpecOf,
} from '../../rider/look';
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
type Stand = Standing | 'flag';
const STANDS: Stand[] = ['cheer', 'clap', 'flag', 'wave', 'cheer', 'flag'];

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
 * The fans' life, in the vertex shader, each fan on its own beat (from
 * where it stands): raised arms swing about the shoulder, a flag with its
 * pole, the cloth rippling on top; the cheering ones hop. Both the figure
 * and its shadow move
 */
const FAN_MOTION = /* glsl */ `
{
  #ifdef USE_INSTANCING
  vec2 at = instanceMatrix[3].xz;
  #else
  vec2 at = vec2(0.0);
  #endif
  float phase = fract(sin(dot(at, vec2(12.9898, 78.233))) * 43758.5453) * 6.283;
  float t = uFanTime * 3.2 + phase;
  // Raised arms: what is above the shoulders and out to the side
  float arm = smoothstep(1.38, 1.62, posed.y) * smoothstep(0.13, 0.22, abs(posed.x));
  vec2 pivot = vec2(sign(posed.x) * 0.19, 1.4);
  float swing = sin(t) * 0.3 * arm;
  vec2 d = transformed.xy - pivot;
  float c = cos(swing);
  float s = sin(swing);
  transformed.xy = pivot + vec2(c * d.x - s * d.y, s * d.x + c * d.y);
  // The cloth: rippling more towards its free end
  transformed.z += sin(t * 1.7 - posed.x * 6.0) * 0.07 * cloth;
  // Hopping, the cheering ones (both arms up)
  transformed.y += max(0.0, sin(t * 0.9)) * 0.06 * hop;
}
`;

/** Draws a material's points where the figure stands, not at rest */
function posed<M extends THREE.Material>(material: M): M {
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
        '#include <common>\nattribute vec3 posed;\nattribute vec3 posedNormal;\nattribute float cloth;\nattribute float hop;',
      )
      .replace(
        '#include <defaultnormal_vertex>',
        'objectNormal = posedNormal;\n#include <defaultnormal_vertex>',
      )
      .replace(
        '#include <project_vertex>',
        `transformed = posed;
${FAN_MOTION}
#include <project_vertex>`,
      );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      '#include <common>\nuniform float uFanTime;',
    );
    shader.uniforms.uFanTime = islandUniforms.uTime;
    // Small and far, their glossy parts are a pixel wide
    withoutFlares(shader);
  };
  material.customProgramCacheKey = () => `${key}|posed`;
  return material;
}

/** The shadow of a posed figure */
function posedDepth(): THREE.MeshDepthMaterial {
  const depth = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
  });
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.uFanTime = islandUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec3 posed;\nattribute float cloth;\nattribute float hop;\nuniform float uFanTime;',
      )
      .replace(
        '#include <project_vertex>',
        `transformed = posed;\n${FAN_MOTION}\n#include <project_vertex>`,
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

/** A figure's look: casual colours on the riders' sculpture */
function lookFor(index: number) {
  const random = rng(5100 + index * 31);
  const one = <T>(values: readonly T[]) =>
    values[Math.floor(random() * values.length)];
  const hair = one(HAIRS.filter((h) => h !== 'bald' || random() < 0.4));
  const spec = riderSpecOf({
    skin: SKINS[(index * 5) % SKINS.length],
    face: FACES[index % FACES.length],
    hair,
    hairColour: one(HAIR_COLOURS),
    beard: one(BEARDS),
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
  const y0 = hand.y - 0.25;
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
  geometry.setAttribute('cloth', new THREE.Float32BufferAttribute(cloths, 1));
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

/** One figure, baked: its parts, a geometry and a material each */
function bakeFigure(index: number): Baked {
  const spec = lookFor(index);
  const rider = buildRider(spec as Parameters<typeof buildRider>[0], 'game');
  const stand = STANDS[index % STANDS.length];
  rider.stand(stand === 'flag' ? 'wave' : stand);
  rider.object.updateMatrixWorld(true);
  const depth = posedDepth();
  const near: ModelPart[] = [];
  const far: ModelPart[] = [];
  const point = new THREE.Vector3();
  const hop = stand === 'cheer' ? 1 : 0;
  // Turned to face +z, as the island's figures do (they face the road)
  const turn = new THREE.Matrix4().makeRotationY(-Math.PI / 2);
  const finish = (geometry: THREE.BufferGeometry, count: number) => {
    if (!geometry.getAttribute('cloth'))
      geometry.setAttribute(
        'cloth',
        new THREE.BufferAttribute(new Float32Array(count), 1),
      );
    geometry.setAttribute(
      'hop',
      new THREE.BufferAttribute(new Float32Array(count).fill(hop), 1),
    );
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
    // Normals where it stands: worked out from the posed points
    const shape = new THREE.BufferGeometry();
    shape.setAttribute('position', new THREE.BufferAttribute(placed, 3));
    if (source.index) shape.setIndex(source.index);
    shape.computeVertexNormals();
    mendNormals(shape.getAttribute('normal'), source.getAttribute('normal'));
    const geometry = source.clone();
    geometry.deleteAttribute('skinIndex');
    geometry.deleteAttribute('skinWeight');
    geometry.setAttribute('posed', new THREE.BufferAttribute(placed, 3));
    geometry.setAttribute('posedNormal', shape.getAttribute('normal'));
    finish(geometry, count);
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
    const close = small
      ? geometry
      : reduce(geometry, {
          triangles: Math.max(32, Math.round(triangles(geometry) * 0.3)),
          error: 0.01,
        });
    for (const m of materials) {
      const material = posed(m as THREE.Material);
      material.userData.depth = depth;
      near.push({ geometry: close, material });
      if (reduced) far.push({ geometry: reduced, material });
    }
  });
  if (stand === 'flag') {
    // In the raised (left) hand, the cloth flying outwards
    const hand = rider.object.getObjectByName('handL');
    if (hand) {
      const at = new THREE.Vector3()
        .setFromMatrixPosition(hand.matrixWorld)
        .applyMatrix4(turn);
      const geometry = flagGeometry(
        at,
        Math.sign(at.x) || 1,
        FLAGS[index % FLAGS.length],
      );
      const count = geometry.getAttribute('position').count;
      geometry.setAttribute('posed', geometry.getAttribute('position'));
      geometry.setAttribute('posedNormal', geometry.getAttribute('normal'));
      finish(geometry, count);
      const material = posed(flagMaterial());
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
    const { near, far } = bakeFigure(i);
    set.set(FAN_MODELS[i], {
      name: FAN_MODELS[i],
      near,
      mid: far,
      far,
    });
  }
  return set;
}
