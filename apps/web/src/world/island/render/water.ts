import * as THREE from 'three';

import type { BakedRelief } from '../baked';
import { Ground, MORPH_GLSL } from '../ground';
import { LAKE } from '../plan';
import { SEA_LEVEL } from '../relief';
import type { Stream } from '../streams';
import { NOISE_GLSL, islandUniforms } from './shared';
import { SKY } from './sky';

/** Texels per side of the depth map the water reads */
const DEPTH_MAP = 512;
/** Depths the map holds, m: -40 to +10 around sea level */
const DEPTH_LOW = -40;
const DEPTH_RANGE = 50;

/**
 * The sea, one plane and one shader: turquoise over the sand, deep blue
 * further out, a line of foam where it meets the beach, sun glints on small
 * moving waves. The depth comes from a small height texture, so there is no
 * depth pre-pass to pay for.
 */
export function waterMesh(
  field: BakedRelief,
  size: number,
  level = SEA_LEVEL,
): THREE.Mesh {
  const data = new Uint8Array(DEPTH_MAP * DEPTH_MAP);
  const span = (field.size - 1) * field.cell;
  for (let j = 0; j < DEPTH_MAP; j += 1)
    for (let i = 0; i < DEPTH_MAP; i += 1) {
      const gi = Math.round((i / (DEPTH_MAP - 1)) * (field.size - 1));
      const gj = Math.round((j / (DEPTH_MAP - 1)) * (field.size - 1));
      // Depths measured from this water's own surface
      const h = field.heights[gj * field.size + gi] - level;
      data[j * DEPTH_MAP + i] = Math.round(
        Math.min(1, Math.max(0, (h - DEPTH_LOW) / DEPTH_RANGE)) * 255,
      );
    }
  const depth = new THREE.DataTexture(
    data,
    DEPTH_MAP,
    DEPTH_MAP,
    THREE.RedFormat,
  );
  depth.magFilter = THREE.LinearFilter;
  depth.minFilter = THREE.LinearFilter;
  depth.needsUpdate = true;

  const material = new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uDepth: { value: depth },
        uOrigin: { value: field.origin },
        uSpan: { value: span },
        uShallow: {
          value: new THREE.Color().setHex(0x58d6c8, THREE.SRGBColorSpace),
        },
        uMid: {
          value: new THREE.Color().setHex(0x1f9fc4, THREE.SRGBColorSpace),
        },
        uDeep: {
          value: new THREE.Color().setHex(0x0d4f86, THREE.SRGBColorSpace),
        },
        uSky: { value: SKY.horizon },
      },
    ]),
    vertexShader: /* glsl */ `
#include <fog_pars_vertex>
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`,
    fragmentShader: /* glsl */ `
#include <fog_pars_fragment>
uniform float uTime;
uniform vec3 uSunDirection;
uniform sampler2D uDepth;
uniform float uOrigin;
uniform float uSpan;
uniform vec3 uShallow;
uniform vec3 uMid;
uniform vec3 uDeep;
uniform vec3 uSky;
varying vec3 vWorld;
${NOISE_GLSL}
void main() {
  vec2 uv = (vWorld.xz - uOrigin) / uSpan;
  float ground = ${DEPTH_LOW.toFixed(1)} + texture2D(uDepth, uv).r * ${DEPTH_RANGE.toFixed(1)};
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) ground = ${DEPTH_LOW.toFixed(1)};
  float depth = max(0.0, -ground);

  // Small waves: the slope of two drifting noises
  vec2 p = vWorld.xz * 0.08;
  float e = 0.35;
  float n0 = islandNoise(p + uTime * 0.06) + islandNoise(p * 2.3 - uTime * 0.09) * 0.5;
  float nx = islandNoise(p + vec2(e, 0.0) + uTime * 0.06) + islandNoise((p + vec2(e, 0.0)) * 2.3 - uTime * 0.09) * 0.5;
  float nz = islandNoise(p + vec2(0.0, e) + uTime * 0.06) + islandNoise((p + vec2(0.0, e)) * 2.3 - uTime * 0.09) * 0.5;
  // Waves fade with distance: past a few hundred metres they would only shimmer
  float near = 1.0 - smoothstep(150.0, 900.0, distance(cameraPosition, vWorld));
  vec3 normal = normalize(vec3((n0 - nx) * 0.6 * near, 1.0, (n0 - nz) * 0.6 * near));

  vec3 colour = mix(uShallow, uMid, smoothstep(0.3, 5.0, depth));
  colour = mix(colour, uDeep, smoothstep(5.0, 28.0, depth));

  vec3 view = normalize(cameraPosition - vWorld);
  float fresnel = pow(1.0 - max(dot(view, normal), 0.0), 4.0);
  colour = mix(colour, uSky, fresnel * 0.55);
  vec3 halfway = normalize(view + normalize(uSunDirection));
  colour += vec3(1.0, 0.95, 0.85) * pow(max(dot(normal, halfway), 0.0), 220.0) * 1.4;

  // Foam where the sea meets the sand, breathing with the swell
  float swell = 0.5 + 0.5 * sin(uTime * 0.9 + islandNoise(vWorld.xz * 0.02) * 6.28);
  float foamBand = 1.0 - smoothstep(0.0, 0.5 + swell * 0.6, depth);
  float foam = foamBand * smoothstep(0.35, 0.6, islandNoise(vWorld.xz * 0.35 + uTime * 0.15));
  colour = mix(colour, vec3(0.97, 0.99, 1.0), clamp(foam + foamBand * 0.25, 0.0, 1.0));

  gl_FragColor = vec4(colour, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`,
  });
  material.uniforms.uTime = islandUniforms.uTime;
  material.uniforms.uSunDirection = islandUniforms.uSunDirection;
  const geometry = new THREE.PlaneGeometry(size, size, 1, 1);
  geometry.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = level;
  mesh.name = 'water';
  return mesh;
}

/** The lake in the valley: the same water, a disc at its own level */
export function lakeMesh(field: BakedRelief): THREE.Mesh {
  const mesh = waterMesh(field, 1, LAKE.level);
  mesh.geometry.dispose();
  mesh.geometry = new THREE.CircleGeometry(LAKE.radius * 1.7, 48).rotateX(
    -Math.PI / 2,
  );
  mesh.position.set(LAKE.at[0], LAKE.level, LAKE.at[1]);
  mesh.name = 'lake';
  return mesh;
}

/**
 * The streams' water: a ribbon along each, a little wider than its bed so
 * the edges sink into the banks. The shader runs ripples down the stream,
 * faster where it is steep, white where it tumbles (cascades) and along its
 * edges.
 */
/**
 * A stream resampled every `step` m along a Catmull-Rom curve through its
 * samples: its bends round, its bed, width and distance interpolated
 */
function smoothStream(stream: Stream, step: number): Stream {
  const n = stream.xs.length;
  if (n < 3) return stream;
  const total = stream.distances[n - 1] - stream.distances[0];
  const count = Math.max(2, Math.ceil(total / step) + 1);
  const out: Stream = {
    xs: new Float32Array(count),
    zs: new Float32Array(count),
    beds: new Float32Array(count),
    widths: new Float32Array(count),
    distances: new Float32Array(count),
  };
  const cr = (p0: number, p1: number, p2: number, p3: number, t: number) =>
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  let k = 0;
  for (let i = 0; i < count; i += 1) {
    const d = stream.distances[0] + (total * i) / (count - 1);
    while (k < n - 2 && stream.distances[k + 1] < d) k += 1;
    const span = stream.distances[k + 1] - stream.distances[k] || 1;
    const t = Math.min(1, Math.max(0, (d - stream.distances[k]) / span));
    const i0 = Math.max(0, k - 1);
    const i3 = Math.min(n - 1, k + 2);
    out.xs[i] = cr(
      stream.xs[i0],
      stream.xs[k],
      stream.xs[k + 1],
      stream.xs[i3],
      t,
    );
    out.zs[i] = cr(
      stream.zs[i0],
      stream.zs[k],
      stream.zs[k + 1],
      stream.zs[i3],
      t,
    );
    out.beds[i] = stream.beds[k] + (stream.beds[k + 1] - stream.beds[k]) * t;
    out.widths[i] =
      stream.widths[k] + (stream.widths[k + 1] - stream.widths[k]) * t;
    out.distances[i] = d;
  }
  return out;
}

export function streamMesh(streams: Stream[], ground: Ground): THREE.Mesh {
  const positions: number[] = [];
  const uvs: number[] = [];
  const flows: number[] = [];
  // Far off, the water lies on the coarse ground: a stripe, not a gap
  const coarse: number[] = [];
  const indices: number[] = [];
  for (const raw of streams) {
    // A smooth line through the stream's samples: no corners at its bends
    const stream = smoothStream(raw, 2);
    const n = stream.xs.length;
    const first = positions.length / 3;
    for (let k = 0; k < n; k += 1) {
      const a = Math.max(0, k - 1);
      const b = Math.min(n - 1, k + 1);
      const tx = stream.xs[b] - stream.xs[a];
      const tz = stream.zs[b] - stream.zs[a];
      const length = Math.hypot(tx, tz) || 1;
      const width = stream.widths[k];
      // A little past the bed's edge, over the flat shore (see Ground):
      // the last of it fades out over the wet pebbles
      const half = width / 2 + 0.9;
      const y = Ground.waterLevel(stream.beds[k], width);
      // How steeply the bed drops here, over ±4 m
      const a2 = Math.max(0, k - 2);
      const b2 = Math.min(n - 1, k + 2);
      const drop =
        (stream.beds[a2] - stream.beds[b2]) /
        Math.max(1, stream.distances[b2] - stream.distances[a2]);
      for (const side of [-1, 1]) {
        positions.push(
          stream.xs[k] - (tz / length) * half * side,
          y,
          stream.zs[k] + (tx / length) * half * side,
        );
        // u across (-1 to 1, the bed's edges at ±width/2 / half), v along in m
        uvs.push((side * half) / (width / 2), stream.distances[k]);
        flows.push(drop);
        const p = positions.length - 3;
        coarse.push(ground.macro(positions[p], positions[p + 2]) + 0.15);
      }
      if (k + 1 < n) {
        const i = first + k * 2;
        indices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
      }
    }
    // The spring's pool: a disc rounding off the ribbon's square head,
    // still water (no flow), its rim the bed's edge
    const r = stream.widths[0] / 2 + 0.9;
    const y = Ground.waterLevel(stream.beds[0], stream.widths[0]);
    const centre = positions.length / 3;
    const pushPoint = (x: number, z: number, u: number) => {
      positions.push(x, y, z);
      uvs.push(u, stream.distances[0]);
      flows.push(0);
      coarse.push(ground.macro(x, z) + 0.15);
    };
    pushPoint(stream.xs[0], stream.zs[0], 0);
    const rim = 24;
    for (let a = 0; a <= rim; a += 1) {
      const angle = (a / rim) * Math.PI * 2;
      pushPoint(
        stream.xs[0] + Math.cos(angle) * r,
        stream.zs[0] + Math.sin(angle) * r,
        r / (stream.widths[0] / 2),
      );
      // Wound to face up
      if (a > 0) indices.push(centre, centre + a + 1, centre + a);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('flow', new THREE.Float32BufferAttribute(flows, 1));
  geometry.setAttribute('coarse', new THREE.Float32BufferAttribute(coarse, 1));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();

  const material = new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uShallow: {
          value: new THREE.Color().setHex(0x6cb8a6, THREE.SRGBColorSpace),
        },
        uDeep: {
          value: new THREE.Color().setHex(0x23667a, THREE.SRGBColorSpace),
        },
        uSky: { value: SKY.horizon },
      },
    ]),
    vertexShader: /* glsl */ `
#include <fog_pars_vertex>
attribute float flow;
attribute float coarse;
${MORPH_GLSL}
varying vec2 vStream;
varying float vFlow;
varying vec3 vWorld;
void main() {
  vStream = uv;
  vFlow = flow;
  vec4 world = modelMatrix * vec4(position, 1.0);
  world.y = mix(world.y, coarse, islandMorph(world.xz));
  vWorld = world.xyz;
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`,
    fragmentShader: /* glsl */ `
#include <fog_pars_fragment>
uniform float uTime;
uniform vec3 uSunDirection;
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform vec3 uSky;
varying vec2 vStream;
varying float vFlow;
varying vec3 vWorld;
${NOISE_GLSL}
void main() {
  float across = vStream.x;
  // Ripples carried downstream, faster where the bed drops
  float speed = 0.9 + clamp(vFlow, 0.0, 0.4) * 14.0;
  vec2 p = vec2(across * 1.6, vStream.y * 0.35 - uTime * speed);
  float e = 0.25;
  float n0 = islandNoise(p) + islandNoise(p * 2.7 + 3.1) * 0.5;
  float nx = islandNoise(p + vec2(e, 0.0)) + islandNoise((p + vec2(e, 0.0)) * 2.7 + 3.1) * 0.5;
  float nz = islandNoise(p + vec2(0.0, e)) + islandNoise((p + vec2(0.0, e)) * 2.7 + 3.1) * 0.5;
  vec3 normal = normalize(vec3((n0 - nx) * 0.5, 1.0, (n0 - nz) * 0.5));

  // Deeper in the middle of the bed; at the edges the pebbles show through
  float middle = 1.0 - smoothstep(0.1, 0.95, abs(across));
  vec3 colour = mix(uShallow, uDeep, middle * 0.8);
  colour = mix(colour, vec3(0.55, 0.56, 0.42), smoothstep(0.75, 1.1, abs(across)) * 0.55);
  vec3 view = normalize(cameraPosition - vWorld);
  float fresnel = pow(1.0 - max(dot(view, normal), 0.0), 4.0);
  colour = mix(colour, uSky, fresnel * 0.45);
  vec3 halfway = normalize(view + normalize(uSunDirection));
  colour += vec3(1.0, 0.95, 0.85) * pow(max(dot(normal, halfway), 0.0), 160.0) * 1.1;

  // White water where it tumbles (cascades), a thin line where it laps the bank
  float steep = smoothstep(0.04, 0.16, vFlow);
  float streaks = smoothstep(0.5, 0.8, islandNoise(vec2(across * 5.0, vStream.y * 0.6 - uTime * speed * 1.7)));
  float lap = smoothstep(0.9, 1.15, abs(across)) * smoothstep(0.5, 0.75, islandNoise(vStream * vec2(4.0, 0.9) + uTime * 0.4));
  colour = mix(colour, vec3(0.94, 0.97, 1.0), clamp(steep * (0.3 + streaks * 0.7) + lap * 0.45, 0.0, 1.0));

  // The edge: a bright lip of foam where it laps the pebbles, then the
  // water thins out to nothing over them
  float edge = abs(across);
  float lip = smoothstep(0.86, 0.98, edge) * (1.0 - smoothstep(1.02, 1.12, edge));
  colour = mix(colour, vec3(0.92, 0.97, 0.98), lip * (0.45 + 0.35 * islandNoise(vStream * vec2(6.0, 1.3) - uTime * 0.3)));
  float alpha = 1.0 - smoothstep(1.05, 1.32, edge);
  gl_FragColor = vec4(colour, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`,
  });
  material.uniforms.uTime = islandUniforms.uTime;
  material.uniforms.uSunDirection = islandUniforms.uSunDirection;
  material.transparent = true;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'streams';
  return mesh;
}
