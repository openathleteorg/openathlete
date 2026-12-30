import * as THREE from 'three';

/**
 * Dithered level-of-detail transitions. Where a model hands over from one
 * level of detail to the next, both are drawn across a band of distance,
 * each discarding a complementary half of the pixels through a fixed
 * screen pattern: the outgoing model dissolves as the incoming one forms,
 * with no frame where either pops. The far end of the last level fades
 * out the same way. Distances are measured on the ground from the camera
 * to each instance's origin, so a model fades as a whole.
 *
 * "The camera" is the rider's view, given in `lodEye`, never the shader's
 * own cameraPosition: while the sun's shadows are drawn that is the sun,
 * hundreds of metres away, and every tree would fade out of its own shadow.
 */

/** Where the view is, for every faded material: set before each frame */
export const lodEye = { value: new THREE.Vector3() };

/** How far everything is drawn, 1 as designed: shorter on a modest device */
export const lodReach = { value: 1 };

export interface FadeRange {
  /** Fully drawn from `inEnd`, fading in from `inStart` (no fade in: both 0) */
  inStart: number;
  inEnd: number;
  /** Fully drawn up to `outStart`, gone at `outEnd` */
  outStart: number;
  outEnd: number;
}

/** The fade a part of a model needs, prepended to whatever shader it has */
const VERTEX = /* glsl */ `
varying float vLodDistance;
uniform vec3 uLodEye;
uniform float uLodReach;
`;
const VERTEX_BODY = /* glsl */ `
{
  #ifdef USE_INSTANCING
  vec3 lodOrigin = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  #else
  vec3 lodOrigin = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  #endif
  vLodDistance = distance(lodOrigin.xz, uLodEye.xz) / uLodReach;
}
`;
const FRAGMENT = /* glsl */ `
varying float vLodDistance;
uniform vec4 uLodFade;
// Interleaved gradient noise (Jimenez 2014): a screen pattern with no clumps
float lodDither(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}
`;
const FRAGMENT_BODY = /* glsl */ `
{
  float lodNoise = lodDither(gl_FragCoord.xy);
  // Fading in keeps the pixels the outgoing level gives up, and only those
  float lodIn = uLodFade.y > uLodFade.x ? smoothstep(uLodFade.x, uLodFade.y, vLodDistance) : 1.0;
  float lodOut = 1.0 - smoothstep(uLodFade.z, uLodFade.w, vLodDistance);
  if (lodNoise < 1.0 - lodIn || lodNoise >= lodOut) discard;
}
`;

/** Adds the fade to a shader that three.js is about to compile */
function inject(
  shader: THREE.WebGLProgramParametersWithUniforms,
  fade: THREE.Vector4,
) {
  shader.uniforms.uLodFade = { value: fade };
  shader.uniforms.uLodEye = lodEye;
  shader.uniforms.uLodReach = lodReach;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VERTEX}`)
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>\n${VERTEX_BODY}`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${FRAGMENT}`)
    .replace(
      '#include <clipping_planes_fragment>',
      `#include <clipping_planes_fragment>\n${FRAGMENT_BODY}`,
    );
}

const cache = new WeakMap<THREE.Material, Map<string, THREE.Material>>();

/**
 * The material with the fade added: a clone that keeps the original's own
 * shader changes (wind, grain, animation), cached per range so models
 * sharing a material share its faded twins too.
 */
export function fadedMaterial<T extends THREE.Material>(
  material: T,
  range: FadeRange,
): T {
  const key = `${range.inStart}:${range.inEnd}:${range.outStart}:${range.outEnd}`;
  let byRange = cache.get(material);
  if (!byRange) {
    byRange = new Map();
    cache.set(material, byRange);
  }
  const cached = byRange.get(key);
  if (cached) return cached as T;
  const faded = material.clone() as T;
  const base = material.onBeforeCompile;
  const fade = new THREE.Vector4(
    range.inStart,
    range.inEnd,
    range.outStart,
    range.outEnd,
  );
  faded.onBeforeCompile = (shader, renderer) => {
    base.call(material, shader, renderer);
    inject(shader, fade);
  };
  const baseKey = material.customProgramCacheKey();
  faded.customProgramCacheKey = () => `${baseKey}|lod-fade`;
  // A clone loses the original's shadow twin: fade that one as well
  const depth = material.userData.depth as THREE.Material | undefined;
  if (depth) faded.userData.depth = fadedMaterial(depth, range);
  byRange.set(key, faded);
  return faded;
}
