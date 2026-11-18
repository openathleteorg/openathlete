import * as THREE from 'three';

import { CLOUD_GLSL, CLOUD_HEIGHT } from './atmosphere';
import { islandUniforms } from './shared';

/**
 * A painted sky: a gradient from the horizon's haze to a deep blue, a warm
 * glow around the sun, soft clouds drawn in the shader (no texture). The
 * fog takes the horizon's colour, so land fades into sky without a seam.
 */
export const SKY = {
  zenith: new THREE.Color().setHex(0x3f8fde, THREE.SRGBColorSpace),
  horizon: new THREE.Color().setHex(0xcfe6ef, THREE.SRGBColorSpace),
  sunGlow: new THREE.Color().setHex(0xffe2b0, THREE.SRGBColorSpace),
};

const NOON = {
  zenith: new THREE.Color().setHex(0x3f8fde, THREE.SRGBColorSpace),
  horizon: new THREE.Color().setHex(0xcfe6ef, THREE.SRGBColorSpace),
  glow: new THREE.Color().setHex(0xffe2b0, THREE.SRGBColorSpace),
};
const GOLDEN = {
  zenith: new THREE.Color().setHex(0x4f7fc4, THREE.SRGBColorSpace),
  horizon: new THREE.Color().setHex(0xf5c193, THREE.SRGBColorSpace),
  glow: new THREE.Color().setHex(0xffa860, THREE.SRGBColorSpace),
};

/**
 * The sky's colours for a sun this high (rad): clear blue at midday, a
 * peach horizon and an orange glow when the sun is low. Changed in place:
 * the sky, the water and the haze all read these colours.
 */
export function tintSky(elevation: number) {
  const t = 1 - Math.min(1, Math.max(0, (elevation - 0.06) / 0.42));
  SKY.zenith.copy(NOON.zenith).lerp(GOLDEN.zenith, t);
  SKY.horizon.copy(NOON.horizon).lerp(GOLDEN.horizon, t);
  SKY.sunGlow.copy(NOON.glow).lerp(GOLDEN.glow, t);
}

export function skyDome(radius: number): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: islandUniforms.uTime,
      uSunDirection: islandUniforms.uSunDirection,
      uZenith: { value: SKY.zenith },
      uHorizon: { value: SKY.horizon },
      uSunGlow: { value: SKY.sunGlow },
    },
    vertexShader: /* glsl */ `
varying vec3 vDirection;
void main() {
  vDirection = normalize(position);
  vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  // Always at the far plane: the sky never hides anything
  gl_Position = clip.xyww;
}`,
    fragmentShader: /* glsl */ `
uniform float uTime;
uniform vec3 uSunDirection;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunGlow;
varying vec3 vDirection;
${CLOUD_GLSL}
void main() {
  vec3 d = normalize(vDirection);
  float up = max(d.y, 0.0);
  vec3 colour = mix(uHorizon, uZenith, pow(up, 0.55));
  vec3 toSun = normalize(uSunDirection);
  float sun = max(dot(d, toSun), 0.0);
  // The glow round the sun, wide and soft, then the disc itself
  colour += uSunGlow * (pow(sun, 6.0) * 0.32 + pow(sun, 64.0) * 0.5);
  colour += vec3(1.0, 0.96, 0.86) * smoothstep(0.99955, 0.99975, sun) * 6.0;
  // The cloud layer, where this ray meets it: the same clouds whose
  // shadows cross the island
  if (d.y > 0.0) {
    float t = (${CLOUD_HEIGHT.toFixed(1)} - cameraPosition.y) / d.y;
    vec2 at = cameraPosition.xz + d.xz * t;
    float density = islandCloud(at, uTime);
    // Lit from the sun's side, thicker and greyer underneath
    float towards = islandCloud(at + toSun.xz * 260.0, uTime);
    float lit = clamp(1.0 - (towards - density) * 1.6 - density * 0.35, 0.0, 1.0);
    vec3 base = mix(uHorizon * 0.78, vec3(0.74, 0.77, 0.83), 0.5);
    vec3 cloud = mix(base, vec3(1.02, 1.0, 0.97), lit);
    // A silver lining near the sun
    cloud += uSunGlow * pow(sun, 12.0) * (1.0 - density) * 0.8;
    // Thinning out towards the horizon, into the haze
    float far = smoothstep(0.02, 0.16, d.y);
    colour = mix(colour, cloud, density * far * 0.95);
  }
  gl_FragColor = vec4(colour, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 32, 16),
    material,
  );
  mesh.name = 'sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}
