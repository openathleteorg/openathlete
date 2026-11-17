import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import { ROAD_HALF_WIDTH, type RoadSegment } from '../roads';
import { NOISE_GLSL } from './shared';

/** The gravel shoulder each side of the tarmac, m */
const SHOULDER = 1.1;
/** Above the ground under it, m: no z-fighting, no floating */
const LIFT = 0.06;

/**
 * Roads as ribbons following each road's samples, painted by their shader:
 * tarmac with a grain, white edge lines, a dashed centre line, gravel
 * shoulders. u runs across (0 and 1 at the tarmac's edges), v is metres
 * along, so the dashes keep their length whatever the road.
 */
export function roadMeshes(roads: RoadSegment[]): THREE.Object3D {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec2 roadUv;\nvarying vec2 vRoadUv;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvRoadUv = roadUv;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec2 vRoadUv;\n${NOISE_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  float u = vRoadUv.x;
  float v = vRoadUv.y;
  float grain = islandNoise(vec2(u * 9.0, v * 1.4)) * 0.5 + islandNoise(vec2(u * 40.0, v * 6.0)) * 0.5;
  vec3 tarmac = vec3(0.13, 0.135, 0.145) * (0.85 + 0.3 * grain);
  // Lighter where the wheels go
  float tracks = smoothstep(0.12, 0.0, abs(abs(u - 0.5) - 0.25));
  tarmac *= 1.0 + tracks * 0.12;
  vec3 colour = tarmac;
  float edge = step(0.035, u) * step(u, 0.075) + step(0.925, u) * step(u, 0.965);
  float dash = step(abs(u - 0.5), 0.014) * step(fract(v / 12.0), 0.45);
  colour = mix(colour, vec3(0.85, 0.85, 0.82), clamp(edge + dash, 0.0, 1.0));
  // Gravel shoulders outside the tarmac
  float shoulder = step(u, 0.0) + step(1.0, u);
  vec3 gravel = vec3(0.42, 0.36, 0.25) * (0.8 + 0.4 * islandNoise(vec2(u * 30.0, v * 3.0)));
  colour = mix(colour, gravel, shoulder);
  diffuseColor.rgb = colour;
}`,
      );
  };

  const group = new THREE.Group();
  group.name = 'roads';
  const outer = ROAD_HALF_WIDTH + SHOULDER;
  // Across: shoulder, tarmac edge, centre, tarmac edge, shoulder
  const across = [-outer, -ROAD_HALF_WIDTH, 0, ROAD_HALF_WIDTH, outer];
  const geometries: THREE.BufferGeometry[] = [];
  for (const road of roads) {
    const n = road.xs.length;
    const positions = new Float32Array(n * across.length * 3);
    const uvs = new Float32Array(n * across.length * 2);
    for (let k = 0; k < n; k += 1) {
      const a = Math.max(0, k - 1);
      const b = Math.min(n - 1, k + 1);
      const tx = road.xs[b] - road.xs[a];
      const tz = road.zs[b] - road.zs[a];
      const length = Math.hypot(tx, tz) || 1;
      // Left of the direction of travel
      const lx = tz / length;
      const lz = -tx / length;
      across.forEach((offset, c) => {
        const index = k * across.length + c;
        positions[index * 3] = road.xs[k] + lx * offset;
        // Shoulders tip down a little into the verge
        positions[index * 3 + 1] =
          road.ys[k] + LIFT - (Math.abs(offset) > ROAD_HALF_WIDTH ? 0.08 : 0);
        positions[index * 3 + 2] = road.zs[k] + lz * offset;
        uvs[index * 2] = (offset + ROAD_HALF_WIDTH) / (2 * ROAD_HALF_WIDTH);
        uvs[index * 2 + 1] = road.distances[k];
      });
    }
    const indices: number[] = [];
    for (let k = 0; k + 1 < n; k += 1)
      for (let c = 0; c + 1 < across.length; c += 1) {
        const a = k * across.length + c;
        const b = a + 1;
        const d = a + across.length;
        const e = d + 1;
        indices.push(a, b, d, b, e, d);
      }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('roadUv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    // Faces towards the sky, whichever way the road was drawn
    if (
      (geometry.getAttribute('normal') as THREE.BufferAttribute).getY(0) < 0
    ) {
      for (let i = 0; i < indices.length; i += 3)
        [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
    }
    geometries.push(geometry);
  }
  // One mesh for the whole network: one draw call
  const mesh = new THREE.Mesh(mergeGeometries(geometries)!, material);
  mesh.receiveShadow = true;
  mesh.name = 'roads';
  group.add(mesh);
  return group;
}
