import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import { rng } from '../../scene/random';
import { type Ground, MORPH_GLSL } from '../ground';
import { NODES } from '../plan';
import { ROAD_HALF_WIDTH, type RoadSegment, junctions } from '../roads';
import { withAtmosphere } from './atmosphere';
import {
  GROUND_TILE_SIZE,
  SURFACE_GLSL,
  withSurfaces,
} from './ground-textures';
import { NOISE_GLSL } from './shared';

/**
 * The island's roads, as a rider looks at them for hours: tarmac with its
 * grain, its repairs and cracks, the polished wheel tracks and the oil
 * line between them; French markings (dashed edge lines on the lowland
 * roads, solid ones in the mountains, the centre line's 3 m dashes);
 * gravel shoulders. Where roads meet, a junction laid as one surface: the
 * main road runs through with its lines, the side roads open into it on
 * rounded corners, each with its give-way line and a solid centre line on
 * the approach. On the last kilometres of the cols, the fans' words
 * painted on the road.
 */

/** The gravel shoulder each side of the tarmac, m */
export const SHOULDER = 1.1;
/** Above the ground under it, m: no z-fighting, no floating */
/** The tarmac's top above the road's line, m: what a wheel stands on */
export const ROAD_LIFT = 0.06;
const LIFT = ROAD_LIFT;
/** No junction near: the markings' distance to one is this */
const FAR = 1e4;

/** How a ribbon vertex stands to the junctions, for the shader */
interface Info {
  /** m before the junction's mouth (negative inside it) */
  mouth: number;
  /** The lane that gives way: +1 the u > 0.5 half, -1 the other, 0 none */
  entering: number;
  /** 0 a lowland road, 1 a mountain road; 2 a junction surface */
  kind: number;
  /** On a junction: 1 when the main road's left side opens into a side road, +2 for the right */
  mouths: number;
}

const ROAD_GLSL = /* glsl */ `
varying vec2 vRoadUv;
varying vec4 vRoadInfo;
varying vec3 vRoadWorld;
vec3 islandRoadRelief = vec3(0.0);
${NOISE_GLSL}
${SURFACE_GLSL}
`;

export function roadMaterial(offset: number) {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: offset,
    polygonOffsetUnits: offset,
  });
  material.onBeforeCompile = (shader) => {
    withAtmosphere(shader);
    withSurfaces(shader);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec2 roadUv;
attribute vec4 roadInfo;
attribute float coarse;
${MORPH_GLSL}
varying vec2 vRoadUv;
varying vec4 vRoadInfo;
varying vec3 vRoadWorld;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
// Far off the road lies on the coarse ground, as the terrain does
transformed.y = mix(transformed.y, coarse, islandMorph((modelMatrix * vec4(position, 1.0)).xz));
vRoadUv = roadUv;
vRoadInfo = roadInfo;
vRoadWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${ROAD_GLSL}`)
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
normal = normalize(normal + (viewMatrix * vec4(islandRoadRelief, 0.0)).xyz);`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  float u = vRoadUv.x;
  float v = vRoadUv.y;
  float mouth = vRoadInfo.x;
  float entering = vRoadInfo.y;
  float kind = vRoadInfo.z;
  float mouths = vRoadInfo.w;
  vec2 w = vRoadWorld.xz;
  bool junction = kind > 1.5;
  // Inside a junction its own surface is drawn: the ribbons stop at its mouths
  if (!junction && mouth < -0.25) discard;

  // The asphalt's aggregate, from a painted texture: no aliasing at a
  // grazing angle, seamless from road to junction
  vec3 aggregate;
  vec4 roadRelief = islandLayer(w / ${GROUND_TILE_SIZE[4].toFixed(2)}, 4.0, aggregate);
  vec3 tarmac = vec3(0.172, 0.167, 0.16) * aggregate;
  // Stretches resurfaced at different times: broad and soft
  tarmac *= 0.92 + 0.14 * islandNoise(w * 0.011);
  // The road's own wear fades out into a junction, which has none of it
  float detail = junction ? 0.0 : smoothstep(0.0, 10.0, mouth);
  // Repairs: patches of darker, fresher asphalt with soft edges
  float repair = smoothstep(0.62, 0.66, islandNoise(w * vec2(0.09, 0.09) + 3.7));
  tarmac *= 1.0 - 0.14 * repair * detail;
  if (!junction) {
    // Wheels polish two tracks a lane, paler; oil darkens the middle
    float lane = fract(u * 2.0);
    float tracks = smoothstep(0.14, 0.02, abs(lane - 0.27)) + smoothstep(0.14, 0.02, abs(lane - 0.73));
    float drip = smoothstep(0.09, 0.0, abs(lane - 0.5));
    tarmac *= 1.0 + (tracks * 0.14 - drip * 0.1) * detail;
    // Dust and grit swept to the edges
    tarmac = mix(tarmac, vec3(0.34, 0.31, 0.26) * aggregate, smoothstep(0.1, 0.0, min(u, 1.0 - u)) * 0.45 * detail);
  }
  islandRoadRelief = vec3(roadRelief.r - 0.5, 0.0, roadRelief.g - 0.5) * 1.2;
  vec3 colour = tarmac;

  // The markings, a little worn
  float paint = 0.0;
  float inside = step(mouth, 0.0);
  float edgeBand = step(0.035, u) * step(u, 0.075) + step(0.925, u) * step(u, 0.965);
  if (junction) {
    // The main road's lines carry on through, but on a side opening into a side road
    float leftOpen = mod(mouths, 2.0);
    float rightOpen = step(1.5, mouths);
    float left = step(0.925, u) * step(u, 0.965) * (1.0 - leftOpen);
    float right = step(0.035, u) * step(u, 0.075) * (1.0 - rightOpen);
    float through = step(0.5, mouth) * step(abs(u - 0.5), 0.55);
    paint += (left + right) * through;
    paint += step(abs(u - 0.5), 0.014) * step(fract(v / 13.0), 0.23) * through;
  } else {
    // Edge lines: dashed on the lowland roads (3 m, 3.5 m), solid up the mountains
    float edgeDash = kind > 0.5 ? 1.0 : step(fract(v / 6.5), 0.46);
    paint += edgeBand * edgeDash * (1.0 - inside);
    // Centre: 3 m dashes, 10 m gaps; solid on the approach to a give-way
    float approach = step(abs(entering), 0.5) < 0.5 ? step(mouth, 22.0) : 0.0;
    float dash = max(step(fract(v / 13.0), 0.23), approach);
    paint += step(abs(u - 0.5), 0.014) * dash * (1.0 - inside);
    // The give-way line: dashes across the lane that yields, at the mouth
    if (abs(entering) > 0.5 && mouth > 0.1 && mouth < 0.6) {
      float lane = entering > 0.0 ? step(0.5, u) * step(u, 0.95) : step(0.05, u) * step(u, 0.5);
      paint += lane * step(fract(u * 6.4 / 1.0), 0.5);
    }
  }
  paint = clamp(paint, 0.0, 1.0) * (0.8 + 0.2 * islandNoise(w * 3.0));
  colour = mix(colour, vec3(0.86, 0.86, 0.82), paint);

  // Gravel shoulders outside the tarmac; on a junction only its marked band
  float shoulder = junction ? entering : step(u, 0.0) + step(1.0, u);
  if (shoulder > 0.0) {
    // Drawn, not photographed: packed earth with its grit, stones of two
    // sizes lying on it (each its own grey or ochre, turned its own way,
    // lit from one side, a little shade under it), a dark lip where the
    // tarmac stops, and the grass taking over in a clean wavy edge
    float side = min(u, 1.0 - u);
    // The grain's own coordinates, kept small: kilometres from the
    // island's middle a hash of the world's would come out in stripes
    vec2 g = mod(w, 64.0);
    vec3 earth = vec3(0.6, 0.53, 0.41) * (0.9 + 0.16 * islandNoise(w * 0.35));
    // Grit: the grain that still reads from the saddle, where the stones
    // themselves are too small to tell apart
    float grit = islandNoise(g * 16.0);
    float grain = islandNoise(g * 41.0 + 3.1);
    earth *= 0.8 + 0.4 * grit;
    earth = mix(earth, vec3(0.8, 0.77, 0.69), smoothstep(0.66, 0.8, grain) * 0.75);
    earth = mix(earth, vec3(0.3, 0.27, 0.22), smoothstep(0.34, 0.2, grain) * 0.6);
    vec3 gravel = earth;
    for (int layer = 0; layer < 2; layer += 1) {
      // Coarse stones, then small ones between them
      vec2 at = g * (layer == 0 ? 5.5 : 13.0) + float(layer) * 17.3;
      vec2 cell = floor(at);
      float h = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
      float h2 = fract(h * 57.31);
      vec2 f = fract(at) - 0.5 - (vec2(h, fract(h * 13.7)) - 0.5) * 0.5;
      float turn = h2 * 6.2832;
      f = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * f;
      f.x *= 1.0 + 0.7 * h2;
      float d = length(f) / mix(0.13, 0.27, fract(h * 91.7));
      // Too far to tell a stone from the next: the earth's tone alone
      float seen = clamp(2.2 - (fwidth(at.x) + fwidth(at.y)) * 1.4, 0.0, 1.0);
      float soft = max(fwidth(d), 0.02);
      float stone = (1.0 - smoothstep(1.0 - soft, 1.0 + soft, d)) * step(layer == 0 ? 0.16 : 0.1, h) * seen;
      vec3 tone = mix(vec3(0.5, 0.49, 0.47), vec3(0.72, 0.63, 0.47), fract(h * 7.13));
      tone = mix(tone, vec3(0.84, 0.82, 0.76), step(0.86, fract(h * 3.37)));
      // Rounded: brighter towards the sun's side, its crown the brightest
      float crown = clamp(1.0 - d * d, 0.0, 1.0);
      float lit = 0.84 + 0.22 * crown + 0.07 * dot(f, vec2(-0.7, 0.7)) / max(length(f), 1e-3) * min(d, 1.0);
      float shade = smoothstep(1.5, 1.0, length(f + vec2(0.03, -0.03) * (1.0 + 0.7 * h2)) / mix(0.13, 0.27, fract(h * 91.7))) * step(layer == 0 ? 0.16 : 0.1, h) * seen;
      gravel *= 1.0 - 0.3 * shade * (1.0 - stone);
      gravel = mix(gravel, tone * lit, stone);
    }
    // Dust swept off the tarmac lies along its edge
    gravel = mix(gravel, earth * 1.08, smoothstep(-0.03, 0.0, side) * 0.5);
    // The tarmac's lip
    gravel *= 1.0 - 0.35 * smoothstep(-0.02, 0.0, side);
    // The grass edge: it eats into the gravel tuft by tuft along a line
    // that hardly strays. Past it the ground's own grass shows, and its
    // blades lean over the edge
    float tufts = islandNoise(g * 3.1) * 0.6 + islandNoise(g * 9.0 + 7.7) * 0.4;
    float reach = -0.1 + 0.02 * (islandNoise(w * 0.12) - 0.5) + 0.05 * (tufts - 0.5);
    // Soil and roots darken the gravel before the grass closes over it
    gravel = mix(gravel, gravel * vec3(0.62, 0.66, 0.46), smoothstep(reach + 0.03, reach, side));
    if (!junction && side < reach) discard;
    colour = mix(colour, gravel, clamp(shoulder, 0.0, 1.0));
    // Barely any relief: a painted surface
    islandRoadRelief *= 1.0 - clamp(shoulder, 0.0, 1.0);
  }
  diffuseColor.rgb = colour;
}`,
      );
  };
  return material;
}

/** A road's point, height and outward heading at `s` metres from one end */
function pointAlong(road: RoadSegment, atEnd: boolean, s: number) {
  const n = road.xs.length;
  const d = atEnd ? road.length - s : s;
  let k = 0;
  while (k < n - 2 && road.distances[k + 1] < d) k += 1;
  const t = Math.min(
    1,
    Math.max(
      0,
      (d - road.distances[k]) /
        (road.distances[k + 1] - road.distances[k] || 1),
    ),
  );
  const x = road.xs[k] + (road.xs[k + 1] - road.xs[k]) * t;
  const z = road.zs[k] + (road.zs[k + 1] - road.zs[k]) * t;
  const y = road.ys[k] + (road.ys[k + 1] - road.ys[k]) * t;
  let tx = road.xs[k + 1] - road.xs[k];
  let tz = road.zs[k + 1] - road.zs[k];
  const l = Math.hypot(tx, tz) || 1;
  tx /= l;
  tz /= l;
  // Outward: away from the junction
  return atEnd ? { x, y, z, tx: -tx, tz: -tz } : { x, y, z, tx, tz };
}

interface Arm {
  road: RoadSegment;
  atEnd: boolean;
  dx: number;
  dz: number;
  /** m from the junction to its mouth along this arm */
  reach: number;
  main: boolean;
  /** For a side road: which lane gives way, in its ribbon's u */
  entering: number;
}

/** An arm's edge, from the junction out to `length` m (its mouth by default), a metre apart */
function armEdge(arm: Arm, side: 1 | -1, length = arm.reach) {
  const points: { x: number; y: number; z: number }[] = [];
  // A metre apart, and exactly at the mouth
  const stops = Array.from({ length: Math.floor(length) + 1 }, (_, s) => s);
  if (length - stops[stops.length - 1] > 1e-3) stops.push(length);
  for (const s of stops) {
    const p = pointAlong(arm.road, arm.atEnd, s);
    // Right of an outward heading (tx, tz) is (-tz, tx): it faces the next arm
    points.push({
      x: p.x - p.tz * ROAD_HALF_WIDTH * side,
      y: p.y,
      z: p.z + p.tx * ROAD_HALF_WIDTH * side,
    });
  }
  return points;
}

/** Where two edge lines first cross, as indices along each */
function edgeCrossing(
  a: { x: number; z: number }[],
  b: { x: number; z: number }[],
) {
  for (let i = 0; i + 1 < a.length; i += 1)
    for (let k = 0; k + 1 < b.length; k += 1) {
      const rx = a[i + 1].x - a[i].x;
      const rz = a[i + 1].z - a[i].z;
      const sx = b[k + 1].x - b[k].x;
      const sz = b[k + 1].z - b[k].z;
      const den = rx * sz - rz * sx;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((b[k].x - a[i].x) * sz - (b[k].z - a[i].z) * sx) / den;
      const u = ((b[k].x - a[i].x) * rz - (b[k].z - a[i].z) * rx) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return { i: i + t, k: k + u };
    }
  return null;
}

/** The junctions where three roads or more meet, with each arm's mouth */
export function planJunctions(roads: RoadSegment[]) {
  const outer = ROAD_HALF_WIDTH + SHOULDER;
  return junctions(roads)
    .filter((j) => j.arms.length >= 3)
    .map((j) => {
      const node = NODES.find((n) => n.id === j.node)!;
      const main = j.main;
      const axis = main ? j.arms[main[0]] : null;
      const arms: Arm[] = j.arms.map((arm, k) => {
        const isMain = !!main && (k === main[0] || k === main[1]);
        // A side road opens where its edges clear the main road's
        let reach = 9;
        if (axis && !isMain) {
          const sine = Math.max(
            0.4,
            Math.abs(axis.dx * arm.dz - axis.dz * arm.dx),
          );
          reach = outer / sine + 3;
        }
        // The lane that yields: the right-hand one riding in. Riding in on
        // a ribbon drawn outwards is riding against it: its left, u > 0.5
        const entering = isMain ? 0 : arm.atEnd ? -1 : 1;
        return { ...arm, reach, main: isMain, entering };
      });
      // The main road's mouth reaches past the widest side road's corners
      if (main)
        for (const k of main)
          arms[k].reach = Math.max(
            9,
            ...arms
              .filter((a) => !a.main)
              .map((a) => {
                const sine = Math.max(
                  0.4,
                  Math.abs(axis!.dx * a.dz - axis!.dz * a.dx),
                );
                return outer / sine + 4;
              }),
          );
      // Neighbouring arms leaving at a narrow angle overlap for a while:
      // both mouths go out past where their facing edges part, and a corner
      const sorted = [...arms].sort(
        (a, b) => Math.atan2(a.dz, a.dx) - Math.atan2(b.dz, b.dx),
      );
      sorted.forEach((arm, i) => {
        const next = sorted[(i + 1) % sorted.length];
        const meet = edgeCrossing(armEdge(arm, 1, 70), armEdge(next, -1, 70));
        if (!meet) return;
        arm.reach = Math.max(arm.reach, meet.i + 7);
        next.reach = Math.max(next.reach, meet.k + 7);
      });
      return { id: node.id, arms, main, axis };
    });
}

/** The ribbons: one per road, its vertices told about the junctions */
function ribbons(
  roads: RoadSegment[],
  planned: ReturnType<typeof planJunctions>,
) {
  const outer = ROAD_HALF_WIDTH + SHOULDER;
  const across = [-outer, -ROAD_HALF_WIDTH, 0, ROAD_HALF_WIDTH, outer];
  const armOf = (road: RoadSegment, atEnd: boolean) => {
    for (const j of planned)
      for (const arm of j.arms)
        if (arm.road === road && arm.atEnd === atEnd) return arm;
    return null;
  };
  const geometries: THREE.BufferGeometry[] = [];
  for (const road of roads) {
    const n = road.xs.length;
    const start = armOf(road, false);
    const end = armOf(road, true);
    const positions = new Float32Array(n * across.length * 3);
    const uvs = new Float32Array(n * across.length * 2);
    const infos = new Float32Array(n * across.length * 4);
    for (let k = 0; k < n; k += 1) {
      const a = Math.max(0, k - 1);
      const b = Math.min(n - 1, k + 1);
      const tx = road.xs[b] - road.xs[a];
      const tz = road.zs[b] - road.zs[a];
      const length = Math.hypot(tx, tz) || 1;
      // Left of the direction the road is drawn in
      const lx = tz / length;
      const lz = -tx / length;
      // The nearer junction mouth, and how this end yields
      const fromStart = start ? road.distances[k] - start.reach : FAR;
      const fromEnd = end ? road.length - road.distances[k] - end.reach : FAR;
      const near = fromStart < fromEnd ? start : end;
      const info: Info = {
        mouth: Math.min(fromStart, fromEnd),
        entering: near?.entering ?? 0,
        kind: road.edge.profile === 'graded' ? 1 : 0,
        mouths: 0,
      };
      across.forEach((offset, c) => {
        const index = k * across.length + c;
        positions[index * 3] = road.xs[k] + lx * offset;
        // Shoulders tip down a little into the verge
        positions[index * 3 + 1] =
          road.ys[k] + LIFT - (Math.abs(offset) > ROAD_HALF_WIDTH ? 0.08 : 0);
        positions[index * 3 + 2] = road.zs[k] + lz * offset;
        uvs[index * 2] = (offset + ROAD_HALF_WIDTH) / (2 * ROAD_HALF_WIDTH);
        uvs[index * 2 + 1] = road.distances[k];
        infos.set(
          [info.mouth, info.entering, info.kind, info.mouths],
          index * 4,
        );
      });
    }
    const indices: number[] = [];
    for (let k = 0; k + 1 < n; k += 1)
      for (let c = 0; c + 1 < across.length; c += 1) {
        const a = k * across.length + c;
        indices.push(
          a,
          a + 1,
          a + across.length,
          a + 1,
          a + across.length + 1,
          a + across.length,
        );
      }
    const geometry = surface(positions, uvs, infos, indices);
    smoothNormals(geometry, road, across.length);
    geometries.push(geometry);
  }
  return geometries;
}

/**
 * One road's ribbon from its centreline alone, no junction at either end:
 * the menu's small scene lays its mountain road with it, drawn by
 * `roadMaterial` as the island's are
 */
export function roadRibbon(
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  zs: ArrayLike<number>,
): THREE.BufferGeometry {
  const outer = ROAD_HALF_WIDTH + SHOULDER;
  const across = [-outer, -ROAD_HALF_WIDTH, 0, ROAD_HALF_WIDTH, outer];
  const n = xs.length;
  const positions = new Float32Array(n * across.length * 3);
  const uvs = new Float32Array(n * across.length * 2);
  const infos = new Float32Array(n * across.length * 4);
  let distance = 0;
  for (let k = 0; k < n; k += 1) {
    if (k > 0) distance += Math.hypot(xs[k] - xs[k - 1], zs[k] - zs[k - 1]);
    const a = Math.max(0, k - 1);
    const b = Math.min(n - 1, k + 1);
    const length = Math.hypot(xs[b] - xs[a], zs[b] - zs[a]) || 1;
    const lx = (zs[b] - zs[a]) / length;
    const lz = -(xs[b] - xs[a]) / length;
    across.forEach((offset, c) => {
      const index = k * across.length + c;
      positions[index * 3] = xs[k] + lx * offset;
      positions[index * 3 + 1] =
        ys[k] + LIFT - (Math.abs(offset) > ROAD_HALF_WIDTH ? 0.08 : 0);
      positions[index * 3 + 2] = zs[k] + lz * offset;
      uvs[index * 2] = (offset + ROAD_HALF_WIDTH) / (2 * ROAD_HALF_WIDTH);
      uvs[index * 2 + 1] = distance;
      infos.set([FAR, 0, 1, 0], index * 4);
    });
  }
  const indices: number[] = [];
  for (let k = 0; k + 1 < n; k += 1)
    for (let c = 0; c + 1 < across.length; c += 1) {
      const a = k * across.length + c;
      indices.push(
        a,
        a + 1,
        a + across.length,
        a + 1,
        a + across.length + 1,
        a + across.length,
      );
    }
  const geometry = surface(positions, uvs, infos, indices);
  // Its own heights as the coarse ones: nothing to morph into
  const coarse = geometry.getAttribute('coarse') as THREE.BufferAttribute;
  for (let i = 0; i < coarse.count; i += 1)
    coarse.setX(i, positions[i * 3 + 1]);
  return geometry;
}

/** Half the length of road a row's slope is measured over, m */
const SLOPE_REACH = 4;

/**
 * A ribbon's normals from its slope measured over several metres, the
 * same across the road: the baked heights step a little from one sample
 * to the next, and normals from the triangles tilted row by row, which a
 * low sun drew as bands across the road
 */
function smoothNormals(
  geometry: THREE.BufferGeometry,
  road: RoadSegment,
  columns: number,
) {
  const n = road.xs.length;
  const normals = geometry.getAttribute('normal') as THREE.BufferAttribute;
  const flip = normals.getY(0) < 0 ? -1 : 1;
  let a = 0;
  let b = 0;
  const tangent = new THREE.Vector3();
  const left = new THREE.Vector3();
  const normal = new THREE.Vector3();
  for (let k = 0; k < n; k += 1) {
    const d = road.distances[k];
    while (a < k && road.distances[a] < d - SLOPE_REACH) a += 1;
    while (b < n - 1 && road.distances[b + 1] <= d + SLOPE_REACH) b += 1;
    const i = Math.min(a, Math.max(0, k - 1));
    const j = Math.max(b, Math.min(n - 1, k + 1));
    tangent.set(
      road.xs[j] - road.xs[i],
      road.ys[j] - road.ys[i],
      road.zs[j] - road.zs[i],
    );
    if (tangent.lengthSq() < 1e-8) continue;
    tangent.normalize();
    left.set(tangent.z, 0, -tangent.x).normalize();
    normal.crossVectors(tangent, left).normalize();
    if (normal.y * flip < 0) normal.negate();
    for (let c = 0; c < columns; c += 1)
      normals.setXYZ(k * columns + c, normal.x, normal.y, normal.z);
  }
  normals.needsUpdate = true;
}

/** A geometry from its arrays, its faces turned to the sky */
function surface(
  positions: Float32Array,
  uvs: Float32Array,
  infos: Float32Array,
  indices: number[],
) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('roadUv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('roadInfo', new THREE.BufferAttribute(infos, 4));
  // The coarse ground under each vertex, a little above it
  const coarse = new Float32Array(positions.length / 3);
  for (let i = 0; i < coarse.length; i += 1)
    coarse[i] =
      (coarseGround?.macro(positions[i * 3], positions[i * 3 + 2]) ??
        positions[i * 3 + 1]) + 0.3;
  geometry.setAttribute('coarse', new THREE.BufferAttribute(coarse, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute('normal') as THREE.BufferAttribute;
  let up = 0;
  for (let i = 0; i < normals.count; i += 1) up += normals.getY(i);
  if (up < 0) {
    for (let i = 0; i < indices.length; i += 3)
      [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
  }
  return geometry;
}

/**
 * A junction's surface: each arm cut square at its mouth, the corners
 * between neighbouring arms rounded (a curve along both edges into the
 * corner), the whole a fan from the junction's centre, a band of gravel
 * round the corners. Painted in the main road's frame, so its lines run
 * straight through.
 */
export function junctionRing(j: ReturnType<typeof planJunctions>[number]) {
  const arms = [...j.arms].sort(
    (a, b) => Math.atan2(a.dz, a.dx) - Math.atan2(b.dz, b.dx),
  );
  const first = j.arms[0];
  const centre = pointAlong(first.road, first.atEnd, 0);
  const axis = j.axis ?? { dx: 1, dz: 0 };
  // The main road's frame: v along it, u across as on its ribbon
  const frame = (x: number, z: number): [number, number] => {
    const px = x - centre.x;
    const pz = z - centre.z;
    const lateral = px * axis.dz - pz * axis.dx;
    return [
      0.5 + lateral / (2 * ROAD_HALF_WIDTH),
      1000 + px * axis.dx + pz * axis.dz,
    ];
  };
  // Which sides of the main road open into side roads
  let mouths = 0;
  if (j.axis)
    for (const arm of j.arms) {
      if (arm.main) continue;
      const left = arm.dx * axis.dz - arm.dz * axis.dx > 0;
      mouths |= left ? 1 : 2;
    }
  const ring: { x: number; y: number; z: number; corner: boolean }[] = [];
  arms.forEach((arm, i) => {
    const next = arms[(i + 1) % arms.length];
    const right = armEdge(arm, 1);
    const nextLeft = armEdge(next, -1);
    // The arm's mouth, across it
    const cut = right.length - 1;
    ring.push({ ...armEdge(arm, -1)[cut], corner: false });
    ring.push({ ...right[cut], corner: false });
    // Back along this arm's right edge and out along the next one's left,
    // meeting where they cross; that corner rounded off over a few metres
    const meet = edgeCrossing(right, nextLeft);
    const turnAt = meet ? Math.floor(meet.i) : 0;
    const outAt = meet ? Math.ceil(meet.k) : 0;
    const round = 4;
    const from = Math.min(cut, turnAt + round);
    const to = Math.min(nextLeft.length - 1, outAt + round);
    for (let k = cut - 1; k > from; k -= 1)
      ring.push({ ...right[k], corner: true });
    // The rounded corner: a curve between the two edges, through their meeting
    const a = right[from];
    const c = nextLeft[to];
    const at = (line: typeof right, f: number) => {
      const k = Math.min(line.length - 2, Math.floor(f));
      const t = f - k;
      return {
        x: line[k].x + (line[k + 1].x - line[k].x) * t,
        z: line[k].z + (line[k + 1].z - line[k].z) * t,
      };
    };
    const control = meet
      ? at(right, meet.i)
      : { x: (a.x + c.x) / 2, z: (a.z + c.z) / 2 };
    for (let s = 0; s <= 8; s += 1) {
      const t = s / 8;
      const q = (1 - t) * (1 - t);
      const r = 2 * t * (1 - t);
      const p = t * t;
      ring.push({
        x: q * a.x + r * control.x + p * c.x,
        y: a.y + (c.y - a.y) * t,
        z: q * a.z + r * control.z + p * c.z,
        corner: true,
      });
    }
    for (let k = to + 1; k < nextLeft.length - 1; k += 1)
      ring.push({ ...nextLeft[k], corner: true });
  });
  return { ring, centre, frame, mouths };
}

function junctionSurface(j: ReturnType<typeof planJunctions>[number]) {
  const { ring, centre, frame, mouths } = junctionRing(j);
  // The surface: a fan from the centre
  const positions: number[] = [];
  const uvs: number[] = [];
  const infos: number[] = [];
  const kind = 2;
  const push = (x: number, y: number, z: number, gravel = false) => {
    positions.push(x, y, z);
    const [u, v] = frame(x, z);
    uvs.push(gravel ? -0.3 : u, v);
    // With a main road, its lines run on through the junction; the second
    // value marks the gravel band round the corners
    infos.push(j.axis ? 1 : 0, gravel ? 1 : 0, kind, mouths);
  };
  for (const p of ring) push(p.x, p.y + LIFT + 0.01, p.z);
  // Twice a triangle's area in plan, signed
  const area2 = (a: number, b: number, c: number) => {
    const [ax, az] = [positions[a * 3], positions[a * 3 + 2]];
    const [bx, bz] = [positions[b * 3], positions[b * 3 + 2]];
    const [cx, cz] = [positions[c * 3], positions[c * 3 + 2]];
    return (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
  };
  const fan = () => {
    push(centre.x, centre.y + LIFT + 0.01, centre.z);
    const hub = ring.length;
    return ring.flatMap((_, i) => {
      const next = (i + 1) % ring.length;
      // Each facing up, whichever way round the ring turns there
      return area2(hub, i, next) > 0 ? [hub, i, next] : [hub, next, i];
    });
  };
  // A fan from the centre, every triangle turned to face up: a star-shaped
  // ring is filled exactly; one that turns back on itself (six or seven
  // roads meeting) is filled too, where a polygon's triangulation left
  // holes, its overlaps unseen on one flat surface
  const indices = fan();
  // Gravel round the corners
  const base = positions.length / 3;
  let pairs = 0;
  // Each corner point's place in its run, for the band to taper at its ends
  const place = ring.map(() => ({ index: 0, length: 0 }));
  for (let i = 0; i < ring.length;) {
    if (!ring[i].corner) {
      i += 1;
      continue;
    }
    let j = i;
    while (j < ring.length && ring[j].corner) j += 1;
    for (let k = i; k < j; k += 1)
      place[k] = { index: k - i + 1, length: j - i + 1 };
    i = j;
  }
  ring.forEach((p, i) => {
    if (!p.corner) return;
    const taper = Math.sin((place[i].index / place[i].length) * Math.PI);
    // Outwards: square to the ring, on the side away from the centre
    const prev = ring[(i - 1 + ring.length) % ring.length];
    const following = ring[(i + 1) % ring.length];
    let ox = -(following.z - prev.z);
    let oz = following.x - prev.x;
    if (ox * (p.x - centre.x) + oz * (p.z - centre.z) < 0) {
      ox = -ox;
      oz = -oz;
    }
    const l = Math.hypot(ox, oz) || 1;
    push(p.x, p.y + LIFT + 0.009, p.z, true);
    push(
      p.x + (ox / l) * SHOULDER * taper,
      p.y + LIFT - 0.08 * taper,
      p.z + (oz / l) * SHOULDER * taper,
      true,
    );
    const next = ring[(i + 1) % ring.length];
    if (next.corner) {
      const a = base + pairs * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    pairs += 1;
  });
  // The last corner point has no successor pair: drop a dangling quad
  const count = positions.length / 3;
  const safe = indices.filter((_, i, all) => {
    const t = i - (i % 3);
    return all[t] < count && all[t + 1] < count && all[t + 2] < count;
  });
  const geometry = surface(
    new Float32Array(positions),
    new Float32Array(uvs),
    new Float32Array(infos),
    safe,
  );
  // One normal over the whole junction, its tarmac's mean slope: the fan's
  // triangles, each tilted its own way between the centre and the ring,
  // were shaded as facets with creases between them
  const n = ring.length;
  let sx = 0;
  let sz = 0;
  let sxx = 0;
  let szz = 0;
  let sxz = 0;
  let sxy = 0;
  let szy = 0;
  let sy = 0;
  for (const p of ring) {
    const x = p.x - centre.x;
    const z = p.z - centre.z;
    const y = p.y - centre.y;
    sx += x;
    sz += z;
    sy += y;
    sxx += x * x;
    szz += z * z;
    sxz += x * z;
    sxy += x * y;
    szy += z * y;
  }
  // Least squares y = a x + b z + c, centred
  const cxx = sxx - (sx * sx) / n;
  const czz = szz - (sz * sz) / n;
  const cxz = sxz - (sx * sz) / n;
  const cxy = sxy - (sx * sy) / n;
  const czy = szy - (sz * sy) / n;
  const det = cxx * czz - cxz * cxz;
  const a = Math.abs(det) > 1e-6 ? (cxy * czz - czy * cxz) / det : 0;
  const b = Math.abs(det) > 1e-6 ? (czy * cxx - cxy * cxz) / det : 0;
  const normal = new THREE.Vector3(-a, 1, -b).normalize();
  const normals = geometry.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < normals.count; i += 1)
    normals.setXYZ(i, normal.x, normal.y, normal.z);
  return geometry;
}

/**
 * What fans paint on the climbs, each in its own colours: the paint, and
 * the outline round it (null: none). `wide` ones span the whole road
 */
const WORDS: {
  text: string;
  paint: string;
  outline: string | null;
  wide?: boolean;
}[] = [
  { text: 'ALLEZ', paint: '#f6f3ea', outline: null },
  { text: 'ALLEZ !', paint: '#ffd23f', outline: '#1d2a6b' },
  { text: 'COURAGE', paint: '#f6f3ea', outline: '#d4202c' },
  { text: 'VAS-Y', paint: '#ff5a4e', outline: null },
  { text: 'FORZA', paint: '#5fd0ff', outline: '#f6f3ea' },
  { text: 'VAMOS', paint: '#ffd23f', outline: null },
  { text: 'HOP HOP', paint: '#f6f3ea', outline: '#1f8a46' },
  { text: 'OA', paint: '#5fd0ff', outline: '#13205f' },
  { text: 'GO GO GO', paint: '#f6f3ea', outline: null },
  { text: 'ALLEZ ALLEZ', paint: '#f6f3ea', outline: '#d4202c', wide: true },
  { text: 'FORZA OA', paint: '#ffd23f', outline: '#13205f', wide: true },
  { text: '♥', paint: '#ff5a4e', outline: '#f6f3ea' },
  { text: '•••', paint: '#e2343f', outline: '#f6f3ea' },
  { text: 'BRAVO', paint: '#f6f3ea', outline: '#13205f', wide: true },
  { text: 'ALÉ', paint: '#ff8a3d', outline: null },
  { text: 'DAJE', paint: '#f6f3ea', outline: '#1f8a46' },
];

/** The words' texture: one strip each, 4 times as wide as tall */
const WORD_STRIP = 256;

/**
 * A word as a fan paints it with a brush and a spray can: letters each a
 * little turned, raised or larger than the last, a mist of overspray, an
 * outline in a second colour, the paint worn where tyres pass
 */
function paintWord(
  context: CanvasRenderingContext2D,
  word: (typeof WORDS)[number],
  top: number,
  random: () => number,
) {
  const width = context.canvas.width;
  const h = WORD_STRIP;
  const size = h * 0.56;
  context.save();
  context.font = `900 ${size}px Fredoka, Geist, sans-serif`;
  context.textBaseline = 'middle';
  context.textAlign = 'left';
  const letters = [...word.text];
  const widths = letters.map((l) => context.measureText(l).width * 1.04);
  const total = widths.reduce((a, b) => a + b, 0);
  // The whole word inside the strip, a margin all round: never cropped
  const scale = Math.min(1.6, (width * 0.86) / total);
  let x = (width - total * scale) / 2;
  const centre = top + h / 2;
  const placed = letters.map((letter, i) => {
    const w = widths[i] * scale;
    const at = {
      letter,
      x: x + w / 2,
      y: centre + (random() - 0.5) * h * 0.08,
      turn: (random() - 0.5) * 0.22,
      grow: 0.9 + random() * 0.2,
    };
    x += w;
    return at;
  });
  const draw = (fill: boolean, line: number) => {
    for (const p of placed) {
      context.save();
      context.translate(p.x, p.y);
      context.rotate(p.turn);
      context.scale(scale * p.grow, p.grow);
      context.textAlign = 'center';
      if (fill) context.fillText(p.letter, 0, 0);
      else {
        context.lineWidth = line;
        context.strokeText(p.letter, 0, 0);
      }
      context.restore();
    }
  };
  // The overspray: a soft mist of the paint round the letters
  context.shadowColor = word.paint;
  context.shadowBlur = h * 0.08;
  context.fillStyle = word.paint;
  context.globalAlpha = 0.35;
  draw(true, 0);
  context.shadowBlur = 0;
  context.globalAlpha = 1;
  if (word.outline) {
    context.strokeStyle = word.outline;
    context.lineJoin = 'round';
    draw(false, h * 0.09);
  }
  context.fillStyle = word.paint;
  draw(true, 0);
  // Brush strokes: lighter streaks along the letters
  context.globalCompositeOperation = 'source-atop';
  for (let k = 0; k < 40; k += 1) {
    context.strokeStyle = `rgba(255,255,255,${0.05 + random() * 0.1})`;
    context.lineWidth = 2 + random() * 6;
    const y = top + h * (0.2 + random() * 0.6);
    context.beginPath();
    context.moveTo(random() * width, y);
    context.lineTo(random() * width, y + (random() - 0.5) * 10);
    context.stroke();
  }
  context.restore();
}

/** The fans' words: a texture of them, painted on the last 2 km of each col */
function paintedWords(roads: RoadSegment[]): THREE.Mesh | null {
  const canvas = document.createElement('canvas');
  canvas.width = WORD_STRIP * 4;
  canvas.height = WORD_STRIP * WORDS.length;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const random = rng(808);
  const rows = WORDS.length;
  context.clearRect(0, 0, canvas.width, canvas.height);
  WORDS.forEach((word, i) => paintWord(context, word, i * WORD_STRIP, random));
  // Worn: the paint flaked where tyres pass
  context.globalCompositeOperation = 'destination-out';
  for (let k = 0; k < 9000; k += 1) {
    context.fillStyle = `rgba(0,0,0,${0.3 + random() * 0.6})`;
    const r = 1 + random() * 4;
    context.beginPath();
    context.arc(
      random() * canvas.width,
      random() * canvas.height,
      r,
      0,
      Math.PI * 2,
    );
    context.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const random2 = rng(909);
  const col = (id: string) =>
    NODES.find((node) => node.id === id)?.place === 'col';
  for (const road of roads) {
    const toCol = col(road.edge.to);
    const fromCol = col(road.edge.from);
    if (!toCol && !fromCol) continue;
    for (
      let fromTop = 40;
      fromTop < 2000;
      fromTop += 26 + random2() * 50 + fromTop * 0.03
    ) {
      const s = toCol ? road.length - fromTop : fromTop;
      if (s < 25 || s > road.length - 25) continue;
      const index = Math.floor(random2() * WORDS.length);
      const word = WORDS[index];
      // Half-widths: a lane's word fills it, the edge line left clear; a
      // wide one spans the road. Stretched along it, as painters do: seen
      // at a grazing angle from a bike, long letters read as square ones
      const across = word.wide ? 2.85 : 1.2;
      const along = word.wide ? 3.6 : 2.5;
      // Words in either lane, mostly the right; a little askew
      const lane = word.wide ? 0 : random2() < 0.7 ? 1.5 : -1.5;
      const skew = (random2() - 0.5) * 0.5;
      const v0 = 1 - (index + 1) / rows;
      const v1 = 1 - index / rows;
      // Laid on the road row by row, following its slope and its bends:
      // a flat quad sank its far end into the tarmac on a climb
      const steps = 8;
      const base = positions.length / 3;
      for (let r = 0; r <= steps; r += 1) {
        const b = -1 + (2 * r) / steps;
        // Riding up: towards the col; the letters' tops towards it
        const p = pointAlong(road, false, s + (toCol ? b : -b) * along);
        const fx = toCol ? p.tx : -p.tx;
        const fz = toCol ? p.tz : -p.tz;
        for (const a of [-1, 1]) {
          // Right of the way up is (-fz, fx)
          const offset = lane + a * across + b * skew;
          positions.push(
            p.x - fz * offset,
            p.y + LIFT + 0.02,
            p.z + fx * offset,
          );
          // Read from below: the text's left (u = 0) on the rider's left
          uvs.push(a < 0 ? 0 : 1, v0 + ((b + 1) / 2) * (v1 - v0));
        }
      }
      for (let r = 0; r < steps; r += 1) {
        const k = base + r * 2;
        indices.push(k, k + 1, k + 3, k, k + 3, k + 2);
      }
    }
  }
  if (!positions.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    roughness: 0.85,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -6,
    polygonOffsetUnits: -6,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.name = 'painted-words';
  return mesh;
}

/** The ground the roads ease onto far away, set while they are built */
let coarseGround: Ground | null = null;

export function roadMeshes(
  roads: RoadSegment[],
  ground: Ground,
): THREE.Object3D {
  coarseGround = ground;
  const group = new THREE.Group();
  group.name = 'roads';
  const planned = planJunctions(roads);
  // One mesh for the whole network: one draw call
  const network = new THREE.Mesh(
    mergeGeometries(ribbons(roads, planned))!,
    roadMaterial(-2),
  );
  network.receiveShadow = true;
  network.name = 'roads';
  group.add(network);
  // The junctions on top of the ribbons' ends
  if (planned.length) {
    const surfaces = new THREE.Mesh(
      mergeGeometries(planned.map(junctionSurface))!,
      roadMaterial(-4),
    );
    surfaces.receiveShadow = true;
    surfaces.name = 'junctions';
    group.add(surfaces);
  }
  const words = paintedWords(roads);
  if (words) group.add(words);
  return group;
}
