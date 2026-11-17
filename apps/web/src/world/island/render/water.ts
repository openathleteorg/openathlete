import * as THREE from 'three';

import type { BakedRelief } from '../baked';
import { LAKE } from '../plan';
import { SEA_LEVEL } from '../relief';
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
