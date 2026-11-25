import * as THREE from 'three';

import {
  NEAR_SHADOW_LIGHT_GLSL,
  NEAR_SHADOW_PARS_GLSL,
  withNearShadow,
} from './near-shadow';
import { NOISE_GLSL, islandUniforms } from './shared';

/**
 * The island's air: one layer of clouds, defined in world space, that the
 * sky draws and the sun casts through, so every shadow sweeping over the
 * fields belongs to a cloud overhead; and a haze that lies thick in the
 * low valleys and thins with height, as sea air does.
 *
 * Both go into three.js's shared shader chunks, so every material on the
 * island gets them: the sun's light is dimmed under a cloud in the common
 * lighting code, the haze replaces the stock exponential fog.
 */

/** Height of the cloud layer, m */
export const CLOUD_HEIGHT = 1600;
/** The haze thins by e every this many metres up */
const HAZE_SCALE = 420;

/** The cloud layer's density at a world point, 0 to 1, drifting with time */
export const CLOUD_GLSL = /* glsl */ `
${NOISE_GLSL.replace(/island(Hash|Noise|Fbm)/g, 'cloud$1')}
float islandCloud(vec2 xz, float time) {
  vec2 wind = vec2(7.0, 2.5) * time;
  vec2 p = (xz + wind) / 2200.0;
  float cover = cloudFbm(p) + 0.35 * cloudFbm(p * 3.1 + 5.0);
  return smoothstep(0.46, 0.74, cover);
}
`;

let installed = false;

/**
 * Patches the shared chunks once. Materials that want the clouds to drift
 * set `uCloudTime` (see `withAtmosphere`); the others see them still,
 * which nothing small enough to lack it will show.
 */
export function installAtmosphere() {
  if (installed) return;
  installed = true;
  const chunk = THREE.ShaderChunk;

  // The sun dimmed under the clouds
  chunk.lights_pars_begin = `${chunk.lights_pars_begin}
uniform float uCloudTime;
uniform vec3 uCloudSun;
${CLOUD_GLSL}
float islandCloudShadow(vec3 world) {
  // A material that did not ask for the clouds sees none
  if (dot(uCloudSun, uCloudSun) < 0.25) return 1.0;
  // Up the sun's ray to the cloud layer, and how thick it is there
  vec3 toSun = normalize(uCloudSun);
  float up = max(0.08, toSun.y);
  vec2 at = world.xz + toSun.xz * (${CLOUD_HEIGHT.toFixed(1)} - world.y) / up;
  // Even a thin cloud takes most of the sun: soft edges, a full shadow inside
  return 1.0 - 0.6 * smoothstep(0.02, 0.3, islandCloud(at, uCloudTime));
}
${NEAR_SHADOW_PARS_GLSL}`;
  chunk.lights_fragment_begin = chunk.lights_fragment_begin.replace(
    'getDirectionalLightInfo( directionalLight, directLight );',
    `getDirectionalLightInfo( directionalLight, directLight );
		{
		vec3 islandWorld = ( inverse( viewMatrix ) * vec4( geometryPosition, 1.0 ) ).xyz;
		directLight.color *= islandCloudShadow( islandWorld );${NEAR_SHADOW_LIGHT_GLSL}
		}`,
  );

  // Haze by height (Quilez, "better fog"): thick low down, thin above
  chunk.fog_pars_vertex = `#ifdef USE_FOG
varying vec3 vFogWorld;
#endif`;
  chunk.fog_vertex = `#ifdef USE_FOG
vFogWorld = ( inverse( viewMatrix ) * mvPosition ).xyz;
#endif`;
  chunk.fog_pars_fragment = `#ifdef USE_FOG
uniform vec3 fogColor;
varying vec3 vFogWorld;
#ifdef FOG_EXP2
uniform float fogDensity;
#else
uniform float fogNear;
uniform float fogFar;
#endif
#endif`;
  chunk.fog_fragment = `#ifdef USE_FOG
{
  vec3 ray = vFogWorld - cameraPosition;
  float dist = length(ray);
  #ifdef FOG_EXP2
  float b = ${(1 / HAZE_SCALE).toFixed(6)};
  float fall = ray.y * b;
  // The haze met along the ray: its density at the camera's height,
  // integrated through the layers it crosses
  float through = abs(fall) > 1e-3 ? (1.0 - exp(-fall)) / fall : 1.0;
  float amount = dist * fogDensity * exp(-max(cameraPosition.y, 0.0) * b) * through;
  float fogFactor = 1.0 - exp(-amount * amount * 0.6 - amount * 0.4);
  #else
  float fogFactor = smoothstep(fogNear, fogFar, dist);
  #endif
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, clamp(fogFactor, 0.0, 1.0));
}
#endif`;
}

/**
 * Gives a shader the uniforms the atmosphere reads, and the riders'
 * shadows (see near-shadow.ts)
 */
export function withAtmosphere(shader: {
  uniforms: Record<string, THREE.IUniform>;
  fragmentShader: string;
}) {
  shader.uniforms.uCloudTime = islandUniforms.uTime;
  shader.uniforms.uCloudSun = islandUniforms.uSunDirection;
  withNearShadow(shader);
}

/**
 * Keeps a material's light within what a surface can give back. A glossy
 * part a pixel wide (a far rider's lens, a fan's helmet) catches the sun
 * on one burning pixel, or has no value at all where its triangle is
 * flat: the bloom makes a white flare of either, metres wide. Its light
 * is held to a few times white, and what is not a number is black
 */
export function withoutFlares(shader: { fragmentShader: string }) {
  if (shader.fragmentShader.includes('islandNoFlare')) return;
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <opaque_fragment>',
    `// islandNoFlare
outgoingLight = min(outgoingLight, vec3(3.0));
if (!(outgoingLight.r >= 0.0 && outgoingLight.g >= 0.0 && outgoingLight.b >= 0.0)) outgoingLight = vec3(0.0);
#include <opaque_fragment>`,
  );
}

const inAir = new WeakSet<THREE.Material>();

/**
 * Puts a material made elsewhere (a rider's, a bike's) in the island's
 * air: under its clouds and in the riders' shadows, as the island's own
 * materials are. Whatever the material's shader already does is kept
 */
export function inIslandAir(material: THREE.Material) {
  if (inAir.has(material)) return;
  inAir.add(material);
  const compile = material.onBeforeCompile;
  // Read before the hook changes: by default the key is the hook's text
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    withAtmosphere(shader);
    withoutFlares(shader);
    // The sky's map (see sky-environment.ts) is for reflections only:
    // the sky's light is the island's own, not counted twice
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_maps>',
      THREE.ShaderChunk.lights_fragment_maps.replace(
        'iblIrradiance += getIBLIrradiance( geometryNormal );',
        '',
      ),
    );
  };
  material.customProgramCacheKey = () => `${key}|island-air`;
  material.needsUpdate = true;
}
