import * as THREE from 'three';

/**
 * Uniforms every island material reads: one time for the wind and the
 * water, one sun for the sky and the speculars.
 */
export const islandUniforms = {
  uTime: { value: 0 },
  uSunDirection: { value: new THREE.Vector3(0.4, 0.75, 0.3).normalize() },
  uWind: { value: 1 },
  /** Where the rider is (or what is looked at): the crowd follows them */
  uFocus: { value: new THREE.Vector3() },
};

/** Cheap value noise for shaders: no texture, a few ALU */
export const NOISE_GLSL = /* glsl */ `
float islandHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float islandNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(islandHash(i), islandHash(i + vec2(1.0, 0.0)), u.x),
    mix(islandHash(i + vec2(0.0, 1.0)), islandHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float islandFbm(vec2 p) {
  float sum = 0.0;
  float amplitude = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += amplitude * islandNoise(p);
    p *= 2.03;
    amplitude *= 0.5;
  }
  return sum;
}
`;

/** An sRGB colour as the linear values vertex colours take */
export const linear = (hex: number) =>
  new THREE.Color().setHex(hex, THREE.SRGBColorSpace);
