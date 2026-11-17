import * as THREE from 'three';

import { NOISE_GLSL, islandUniforms } from './shared';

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
${NOISE_GLSL}
void main() {
  vec3 d = normalize(vDirection);
  float up = max(d.y, 0.0);
  vec3 colour = mix(uHorizon, uZenith, pow(up, 0.55));
  float sun = max(dot(d, normalize(uSunDirection)), 0.0);
  colour += uSunGlow * (pow(sun, 8.0) * 0.35 + pow(sun, 256.0) * 2.0);
  // Clouds on a flat layer above: large, soft, drifting slowly
  if (d.y > 0.0) {
    vec2 uv = d.xz / (d.y + 0.15) * 1.6 + vec2(uTime * 0.004, 0.0);
    float cover = islandFbm(uv * 1.2);
    float cloud = smoothstep(0.52, 0.75, cover) * smoothstep(0.0, 0.18, d.y);
    vec3 lit = mix(vec3(0.82, 0.86, 0.92), vec3(1.0), smoothstep(0.55, 0.8, islandFbm(uv * 1.2 + 0.08)));
    colour = mix(colour, lit, cloud * 0.9);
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
