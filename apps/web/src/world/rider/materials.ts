import * as THREE from 'three';

import type { Proportions } from './anatomy';
import type { JerseyPattern, RiderSpec } from './spec';

/**
 * The rider's materials. The body is one mesh in one material: its shader
 * dresses it from where each vertex is (limb, distance along it, place on
 * the torso), so the sleeves, shorts and socks lengths, the jersey's
 * pattern, the seams, the zip and the grippers are all drawn, and every
 * choice in the garage is a uniform, never a new mesh.
 *
 * Skin gets a warmth the light alone would not give it (a cheap stand-in
 * for light scattering under the skin); lycra a soft sheen; the eyes a wet
 * clear coat that catches the sun.
 */

const colour = (hex: number) =>
  new THREE.Color().setHex(hex, THREE.SRGBColorSpace);

const PATTERNS: JerseyPattern[] = [
  'plain',
  'band',
  'stripes',
  'hoops',
  'sash',
  'gradient',
  'dots',
  'panels',
];

/** Shared helpers for the rider's shaders */
const COMMON = /* glsl */ `
float riderHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float riderNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(riderHash(i), riderHash(i + vec2(1.0, 0.0)), u.x), mix(riderHash(i + vec2(0.0, 1.0)), riderHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
// A band [a, b] in x, anti-aliased
float riderBand(float x, float a, float b) {
  float w = max(fwidth(x), 1e-4);
  return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x));
}
float riderStep(float edge, float x) {
  float w = max(fwidth(x), 1e-4);
  return smoothstep(edge - w, edge + w, x);
}
`;

export interface BodyLengths {
  /** The neck's axis in the rest pose, and its radius: the collar rings it */
  neck: [THREE.Vector3, THREE.Vector3, number];
  /** m up the spine where the jersey ends */
  hem: number;
  sleeve: number;
  shortsEnd: number;
  sockStart: number;
  torso: number;
}

/** Where the clothes end, for a spec and a body */
export function bodyLengths(
  spec: RiderSpec,
  body: Proportions,
  neck: [THREE.Vector3, THREE.Vector3, number],
): BodyLengths {
  const { s } = body;
  const leg = body.thigh + body.shin;
  return {
    neck,
    hem: 0.075 * s,
    sleeve: spec.jersey.long
      ? body.upper + body.fore + 0.02
      : body.upper * 0.62,
    shortsEnd:
      spec.shorts.style === 'knickers'
        ? body.thigh + 0.1 * s
        : spec.shorts.style === 'shorts'
          ? body.thigh * 0.62
          : body.thigh * 0.72,
    sockStart:
      leg -
      (spec.socks.length === 'high'
        ? 0.19
        : spec.socks.length === 'mid'
          ? 0.12
          : 0.045) *
        s,
    torso: body.torso,
  };
}

/** The body's material: skin and clothes from the vertices' places */
export function bodyMaterial(spec: RiderSpec, lengths: BodyLengths) {
  const material = new THREE.MeshPhysicalMaterial({
    roughness: 0.5,
    metalness: 0,
    sheen: 0.35,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color(0.55, 0.55, 0.6),
  });
  const uniforms = {
    uSkin: { value: colour(spec.skin) },
    uJersey0: { value: colour(spec.jersey.primary) },
    uJersey1: { value: colour(spec.jersey.secondary) },
    uJersey2: { value: colour(spec.jersey.accent) },
    uPattern: { value: PATTERNS.indexOf(spec.jersey.pattern) },
    uShorts: { value: colour(spec.shorts.colour) },
    uShortsAccent: { value: colour(spec.shorts.accent) },
    uSock: { value: colour(spec.socks.colour) },
    uSockAccent: { value: colour(spec.socks.accent) },
    uHem: { value: lengths.hem },
    uSleeve: { value: lengths.sleeve },
    uShortsEnd: { value: lengths.shortsEnd },
    uSockStart: { value: lengths.sockStart },
    uTorso: { value: lengths.torso },
    uNeckA: { value: lengths.neck[0] },
    uNeckB: { value: lengths.neck[1] },
    uNeckR: { value: lengths.neck[2] },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec3 limb;
attribute float legAlong;
attribute float armAlong;
attribute vec2 torso;
varying vec3 vRest;
varying vec3 vLimb;
varying float vLeg;
varying float vArm;
varying vec2 vTorso;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vRest = position;
vLimb = limb;
vLeg = legAlong;
vArm = armAlong;
vTorso = torso;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${COMMON}
varying vec3 vRest;
varying vec3 vLimb;
varying float vLeg;
varying float vArm;
varying vec2 vTorso;
uniform vec3 uNeckA, uNeckB;
uniform float uNeckR;
uniform vec3 uSkin, uJersey0, uJersey1, uJersey2, uShorts, uShortsAccent, uSock, uSockAccent;
uniform float uPattern, uHem, uSleeve, uShortsEnd, uSockStart, uTorso;
float riderSkin = 0.0;
float riderFabric = 0.0;
// The jersey's pattern at a height t (0 hem, 1 collar) and an angle a
// round the body (0 the front, 1 the sides, 2 the back)
vec3 riderJersey(float t, float a) {
  float p = uPattern;
  float side = abs(a);
  vec3 c = uJersey0;
  if (p < 0.5) {
  } else if (p < 1.5) {
    c = mix(c, uJersey1, riderBand(t, 0.48, 0.66));
    c = mix(c, uJersey2, riderBand(t, 0.455, 0.48) + riderBand(t, 0.66, 0.685));
  } else if (p < 2.5) {
    c = mix(c, uJersey1, riderStep(0.5, fract(a * 2.5 + 0.25)));
  } else if (p < 3.5) {
    c = mix(c, uJersey1, riderStep(0.5, fract(t * 4.5)));
  } else if (p < 4.5) {
    float d = t - 0.62 + a * 0.32;
    c = mix(c, uJersey1, riderBand(d, -0.1, 0.1));
    c = mix(c, uJersey2, riderBand(d, 0.1, 0.13) + riderBand(d, -0.13, -0.1));
  } else if (p < 5.5) {
    c = mix(uJersey0, uJersey1, smoothstep(0.15, 1.0, t));
  } else if (p < 6.5) {
    vec2 g = vec2(a * 3.2, t * 7.0);
    vec2 cell = fract(g) - 0.5;
    float r = length(cell);
    float w = max(fwidth(r), 1e-4);
    c = mix(c, uJersey1, 1.0 - smoothstep(0.28 - w, 0.28 + w, r));
  } else {
    c = mix(c, uJersey1, riderBand(side, 0.62, 1.38));
    c = mix(c, uJersey2, riderBand(t, 0.86, 0.95) * (1.0 - riderBand(side, 0.62, 1.38)));
  }
  // The zip down the front
  float zip = riderBand(a, -0.016, 0.016) * riderStep(0.45, t);
  c = mix(c, vec3(0.12), zip * 0.85);
  // Back pockets: three, their tops a darker seam
  float back = riderStep(1.55, side);
  float pocket = riderBand(t, 0.27, 0.295) + (riderBand(side, 1.68, 1.7) + riderBand(side, 1.86, 1.88)) * riderBand(t, 0.05, 0.28);
  c *= 1.0 - 0.28 * pocket * back;
  // Side seams
  c *= 1.0 - 0.18 * riderBand(side, 0.985, 1.015);
  return c;
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  float t = vTorso.x / uTorso;
  // Each part's dress, blended by how much the fragment is on it
  vec3 torsoColour;
  float torsoFabric;
  if (vTorso.x < uHem) {
    torsoColour = uShorts;
    torsoFabric = 1.0;
  } else {
    torsoColour = riderJersey(t, vTorso.y);
    // The hem's gripper
    torsoColour = mix(torsoColour, uJersey2, riderBand(vTorso.x, uHem, uHem + 0.018) * 0.6);
    torsoFabric = 2.0;
  }
  vec3 legColour;
  float legFabric = 0.0;
  if (vLeg < uShortsEnd) {
    legColour = uShorts;
    // The leg's gripper band
    legColour = mix(legColour, uShortsAccent, riderBand(vLeg, uShortsEnd - 0.03, uShortsEnd - 0.012));
    legFabric = 1.0;
  } else if (vLeg > uSockStart) {
    legColour = uSock;
    // The cuff, ribbed, with two stripes
    legColour = mix(legColour, uSockAccent, riderBand(vLeg, uSockStart + 0.016, uSockStart + 0.026) + riderBand(vLeg, uSockStart + 0.034, uSockStart + 0.04));
    legColour *= 0.94 + 0.06 * riderStep(0.5, fract(vLeg * 260.0));
    legFabric = 3.0;
  } else legColour = uSkin;
  vec3 armColour;
  float armFabric = 0.0;
  if (vArm < uSleeve) {
    armColour = uJersey0;
    if (uPattern > 4.5 && uPattern < 5.5) armColour = mix(uJersey0, uJersey1, 0.5);
    if (uPattern > 6.5) armColour = uJersey1;
    // The sleeve's cuff: a band of the accent colour
    armColour = mix(armColour, uJersey2, riderBand(vArm, uSleeve - 0.028, uSleeve));
    armFabric = 2.0;
  } else armColour = uSkin;
  // The collar: a band of the accent round the neck
  vec3 na = vRest - uNeckA;
  vec3 nb = uNeckB - uNeckA;
  float nt = clamp(dot(na, nb) / dot(nb, nb), 0.0, 1.0);
  float neckD = length(na - nb * nt);
  torsoColour = mix(torsoColour, uJersey2, riderBand(neckD, uNeckR * 0.6, uNeckR + 0.016) * step(uHem, vTorso.x));
  vec3 w = vLimb / max(1e-4, vLimb.x + vLimb.y + vLimb.z);
  vec3 c = torsoColour * w.x + legColour * w.y + armColour * w.z;
  riderFabric = dot(vec3(torsoFabric, legFabric, armFabric), w);
  riderSkin = w.y * (legFabric < 0.5 ? 1.0 : 0.0) + w.z * (armFabric < 0.5 ? 1.0 : 0.0);
  // A faint knit: cloth is never a flat colour
  if (riderFabric > 0.5) c *= 0.97 + 0.05 * riderNoise(vec2((vLeg + vArm) * 90.0, vTorso.y * 60.0));
  diffuseColor.rgb = c;
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
// Shorts' lycra shines, the jersey less, socks are matt, skin in between
roughnessFactor = mix(riderFabric < 1.5 ? 0.44 : riderFabric < 2.5 ? 0.46 : 0.82, 0.52, riderSkin);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
// Skin's warmth: light that went in and came out reddened
totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.55, 0.45) * 0.07 * riderSkin;`,
      );
  };
  material.customProgramCacheKey = () => 'rider-body';
  return material;
}

/** The face: skin, lips, brows, the inside of the ears, stubble or a buzz cut */
export function headMaterial(spec: RiderSpec, k: number) {
  const material = new THREE.MeshPhysicalMaterial({
    roughness: 0.5,
    metalness: 0,
    sheen: 0.2,
    sheenColor: new THREE.Color(1, 0.8, 0.75),
    sheenRoughness: 0.4,
  });
  const uniforms = {
    uSkin: { value: colour(spec.skin) },
    uHair: { value: colour(spec.hair.colour) },
    uK: { value: k },
    uStubble: {
      value:
        spec.facialHair === 'stubble' || spec.facialHair === 'beard' ? 1 : 0,
    },
    uBuzz: { value: spec.hair.style === 'buzz' ? 1 : 0 },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 region;\nvarying vec4 vRegion;\nvarying vec3 vLocal;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvRegion = region;\nvLocal = position;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${COMMON}
varying vec4 vRegion;
varying vec3 vLocal;
uniform vec3 uSkin, uHair;
uniform float uK, uStubble, uBuzz;
float riderSkin = 1.0;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 p = vLocal / uK;
  vec3 c = uSkin;
  // Rosier cheeks and nose, a little
  float blush = exp(-pow(length(vec2(p.x - 0.09, p.y - 0.045)) / 0.03, 2.0)) * smoothstep(0.02, 0.05, abs(p.z));
  c = mix(c, c * vec3(1.06, 0.88, 0.86), blush * 0.5);
  // Lips, brows, the ears' bowls, the nostrils: blended in by their weights
  c = mix(c, uSkin * vec3(0.88, 0.62, 0.6), vRegion.x);
  c = mix(c, uHair * 0.9, vRegion.y);
  riderSkin = 1.0 - vRegion.y;
  c = mix(c, uSkin * vec3(0.86, 0.78, 0.76), vRegion.z);
  c = mix(c, uSkin * 0.35, vRegion.w);
  // Stubble: a shadow over the jaw, the chin and the upper lip
  float jaw = smoothstep(0.055, 0.035, p.y) * smoothstep(-0.005, 0.03, p.x) * (1.0 - vRegion.x);
  float lip = smoothstep(0.022, 0.026, p.y) * smoothstep(0.036, 0.03, p.y) * smoothstep(0.1, 0.11, p.x);
  float grain = 0.65 + 0.35 * riderNoise(p.xz * 900.0 + p.y * 400.0);
  c = mix(c, uHair * 0.8, clamp(jaw + lip, 0.0, 1.0) * uStubble * 0.55 * grain);
  // Buzz cut: the scalp tinted above the hairline
  float scalp = riderStep(0.1, p.y - 0.62 * p.x) * riderStep(0.025, p.y - 0.3 * p.x) * step(abs(p.z), 0.12);
  c = mix(c, uHair * 0.85, scalp * uBuzz * (0.6 + 0.4 * grain));
  diffuseColor.rgb = c;
}`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.55, 0.45) * 0.08 * riderSkin;`,
      );
  };
  material.customProgramCacheKey = () => 'rider-head';
  return material;
}

/** An eye: sclera, iris and pupil drawn by the angle from its axis */
export function eyeMaterial(iris: number) {
  const material = new THREE.MeshPhysicalMaterial({
    roughness: 0.25,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
  });
  const uniforms = { uIris: { value: colour(iris) } };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEye;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvEye = normalize(position);',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\n${COMMON}\nvarying vec3 vEye;\nuniform vec3 uIris;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  float a = acos(clamp(vEye.x, -1.0, 1.0));
  float w = max(fwidth(a), 1e-4);
  vec3 sclera = vec3(0.96, 0.94, 0.92);
  // Fibres radiating in the iris, darker at its rim
  float spin = atan(vEye.z, vEye.y);
  vec3 iris = uIris * (0.8 + 0.35 * riderNoise(vec2(spin * 9.0, a * 30.0)));
  iris = mix(iris, uIris * 0.45, smoothstep(0.5, 0.6, a));
  iris = mix(iris, uIris * 1.25, smoothstep(0.32, 0.22, a) * 0.5);
  vec3 c = mix(iris, sclera, smoothstep(0.61 - w, 0.61 + w, a));
  c = mix(vec3(0.02), c, smoothstep(0.24 - w, 0.24 + w, a));
  diffuseColor.rgb = c;
}`,
      );
  };
  material.customProgramCacheKey = () => 'rider-eye';
  return material;
}

/** Hair: its colour, strands suggested by a grain, a soft sheen */
export function hairMaterial(hex: number) {
  const material = new THREE.MeshPhysicalMaterial({
    color: colour(hex),
    roughness: 0.6,
    sheen: 0.6,
    sheenColor: colour(hex).lerp(new THREE.Color(1, 1, 1), 0.35),
    sheenRoughness: 0.35,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLocal;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvLocal = position;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\n${COMMON}\nvarying vec3 vLocal;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
diffuseColor.rgb *= 0.82 + 0.3 * riderNoise(vec2(vLocal.z * 260.0, (vLocal.y + vLocal.x) * 40.0));`,
      );
  };
  material.customProgramCacheKey = () => 'rider-hair';
  return material;
}

/** A painted, part-tagged surface: one colour per region */
export function regionMaterial(
  colours: number[],
  options: THREE.MeshPhysicalMaterialParameters,
  key: string,
  stripe?: { colour: number; width: number },
) {
  const material = new THREE.MeshPhysicalMaterial(options);
  const uniforms = {
    uColours: { value: colours.map(colour) },
    uStripe: { value: colour(stripe?.colour ?? colours[0]) },
    uStripeWidth: { value: stripe?.width ?? 0 },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 region;\nvarying vec4 vRegion;\nvarying vec3 vLocal;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvRegion = region;\nvLocal = position;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${COMMON}
varying vec4 vRegion;
varying vec3 vLocal;
uniform vec3 uColours[${colours.length}];
uniform vec3 uStripe;
uniform float uStripeWidth;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 c = uColours[0];
  // A stripe down the middle of the shell (helmets)
  if (uStripeWidth > 0.0) c = mix(c, uStripe, riderBand(vLocal.z, -uStripeWidth, uStripeWidth));
  ${colours
    .slice(1, 5)
    .map((_, i) => `c = mix(c, uColours[${i + 1}], vRegion.${'xyzw'[i]});`)
    .join('\n  ')}
  diffuseColor.rgb = c;
}`,
      );
  };
  material.customProgramCacheKey = () =>
    `rider-region-${key}-${colours.length}`;
  return material;
}

/** Lenses: tinted, mirrored, the sky in them */
export function lensMaterial(hex: number) {
  return new THREE.MeshPhysicalMaterial({
    color: colour(hex),
    metalness: 0.65,
    roughness: 0.06,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    iridescence: 0.7,
    iridescenceIOR: 1.6,
  });
}

/**
 * The road shoe, painted from its own shape so every edge is crisp: the
 * sole and the cleat under a line, the strap across the forefoot, a
 * stripe sweeping up the side, the heel's tab, the dial and its ring,
 * perforations over the toes. In the shoe's frame: x forward, y up.
 */
export function shoeMaterial(spec: RiderSpec, soleTop: number, s: number) {
  const material = new THREE.MeshPhysicalMaterial({
    roughness: 0.32,
    clearcoat: 0.8,
    clearcoatRoughness: 0.18,
  });
  const uniforms = {
    uUpper: { value: colour(spec.shoes.colour) },
    uAccent: { value: colour(spec.shoes.accent) },
    uSole: { value: colour(spec.shoes.sole) },
    uSoleTop: { value: soleTop },
    uS: { value: s },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLocal;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvLocal = position;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${COMMON}
varying vec3 vLocal;
uniform vec3 uUpper, uAccent, uSole;
uniform float uSoleTop, uS;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 p = vLocal / uS;
  float top = uSoleTop / uS;
  float h = p.y - top;
  float side = abs(p.z);
  vec3 c = uUpper;
  // A stripe sweeping up from the toe to the heel's top, on each side
  float swoosh = riderBand(h - 0.018 - 0.16 * (0.13 - p.x), -0.0035, 0.0035) * riderStep(0.026, side) * riderBand(p.x, -0.05, 0.13);
  c = mix(c, uAccent, swoosh);
  // The strap over the forefoot
  c = mix(c, uAccent, riderBand(p.x, 0.074, 0.098) * riderStep(0.014, h));
  // The heel's tab
  c = mix(c, uAccent, riderStep(0.045, -p.x - 0.022) * riderBand(h, 0.012, 0.07) * (1.0 - riderStep(0.017, side)));
  // Perforations over the toes
  vec2 grid = fract(vec2(p.x, p.z) * 180.0) - 0.5;
  float hole = 1.0 - smoothstep(0.18, 0.28, length(grid));
  c *= 1.0 - 0.35 * hole * riderStep(0.13, p.x) * riderBand(h, 0.016, 0.04);
  // The dial and its ring
  float dial = length(vec2(p.x - 0.036, p.z - 0.01));
  c = mix(c, vec3(0.08), riderStep(0.07, h) * (1.0 - riderStep(0.016, dial)));
  c = mix(c, uAccent, riderStep(0.07, h) * riderBand(dial, 0.0095, 0.012));
  // The sole and the cleat under it
  c = mix(c, uSole, 1.0 - riderStep(0.0025, h));
  c = mix(c, vec3(0.16, 0.17, 0.19), 1.0 - riderStep(-0.011, h));
  diffuseColor.rgb = c;
}`,
      );
  };
  material.customProgramCacheKey = () => 'rider-shoe';
  return material;
}
