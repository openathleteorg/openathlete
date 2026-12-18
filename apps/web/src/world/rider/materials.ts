import * as THREE from 'three';

import type { Proportions } from './anatomy';
import {
  HAIRLINE_GLSL,
  MOUTH_HALF,
  MOUTH_LIFT,
  MOUTH_Y,
  eyeOpening,
  faceOf,
  noseOf,
} from './head';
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
float riderBandW(float x, float a, float b, float w) {
  return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x));
}
float riderStep(float edge, float x) {
  float w = max(fwidth(x), 1e-4);
  return smoothstep(edge - w, edge + w, x);
}
`;

/**
 * The sky on the rider's edges: where the surface turns away from the
 * eye it catches the light of the whole sky behind it. It lifts the rider
 * off the road and the hills, as a rim light lifts an actor off the set
 */
const RIM = /* glsl */ `{
  float rim = 1.0 - clamp(dot(normal, normalize(vViewPosition + 1e-6)), 0.0, 1.0);
  totalEmissiveRadiance += mix(diffuseColor.rgb, vec3(0.75, 0.86, 1.0), 0.35) * rim * rim * rim * 0.2;
}`;

export interface BodyLengths {
  /** The neck's axis in the rest pose, and its radius: the collar rings it */
  neck: [THREE.Vector3, THREE.Vector3, number];
  /** m up the spine where the jersey ends */
  hem: number;
  sleeve: number;
  shortsEnd: number;
  sockStart: number;
  torso: number;
  /** m along the leg and the arm where the knee and the elbow are */
  knee: number;
  elbow: number;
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
    knee: body.thigh,
    elbow: body.upper,
  };
}

/** The body's material: skin and clothes from the vertices' places */
export function bodyMaterial(spec: RiderSpec, lengths: BodyLengths) {
  // Cloth is matte: a broad, soft sheen where it turns away from the eye
  // (lycra's glow along a thigh's edge), no highlight of its own
  const material = new THREE.MeshPhysicalMaterial({
    roughness: 0.9,
    metalness: 0,
    sheen: 0.5,
    sheenRoughness: 0.7,
    sheenColor: new THREE.Color(0.42, 0.42, 0.46),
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
    uKnee: { value: lengths.knee },
    uElbow: { value: lengths.elbow },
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
attribute vec3 torso;
attribute float open;
varying float vOpen;
varying vec3 vRest;
varying vec3 vLimb;
varying float vLeg;
varying float vArm;
varying vec3 vTorso;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vRest = position;
vLimb = limb;
vLeg = legAlong;
vArm = armAlong;
vTorso = torso;
vOpen = open;`,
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
varying vec3 vTorso;
varying float vOpen;
uniform vec3 uNeckA, uNeckB;
uniform float uNeckR;
uniform vec3 uSkin, uJersey0, uJersey1, uJersey2, uShorts, uShortsAccent, uSock, uSockAccent;
uniform float uPattern, uHem, uSleeve, uShortsEnd, uSockStart, uTorso, uKnee, uElbow;
float riderSkin = 0.0;
float riderFabric = 0.0;
// The clothes' relief, m: cloth lies over the skin, a gripper's band over
// the cloth, the jersey gathers in folds where the rider bends
float riderRelief = 0.0;
// Round the torso: 0 the front, 1 the sides, 2 the back
float riderSide = 0.0;
// The logo's four colours, the echo on the back
const vec3 ECHO0 = vec3(0.156, 0.533, 0.972);
const vec3 ECHO1 = vec3(0.631, 0.187, 0.930);
const vec3 ECHO2 = vec3(1.0, 0.262, 0.107);
const vec3 ECHO3 = vec3(0.072, 1.0, 0.397);
// The jersey's pattern at a height t (0 hem, 1 collar) and round the
// body: side from 0 (the front) to 2 (the back), a the same, signed
// (left positive). Everything but the sash is drawn from side: it is
// continuous down the back, where a jumps from 2 to -2
vec3 riderJersey(float t, float a, float side) {
  float p = uPattern;
  vec3 c = uJersey0;
  if (p < 0.5) {
  } else if (p < 1.5) {
    c = mix(c, uJersey1, riderBand(t, 0.48, 0.66));
    c = mix(c, uJersey2, riderBand(t, 0.455, 0.48) + riderBand(t, 0.66, 0.685));
  } else if (p < 2.5) {
    c = mix(c, uJersey1, riderStep(0.5, fract(side * 2.5 + 0.25)));
  } else if (p < 3.5) {
    c = mix(c, uJersey1, riderStep(0.5, fract(t * 4.5)));
  } else if (p < 4.5) {
    float d = t - 0.62 + a * 0.32;
    float w = max(fwidth(t) + fwidth(side) * 0.32, 1e-4);
    c = mix(c, uJersey1, riderBandW(d, -0.1, 0.1, w));
    c = mix(c, uJersey2, riderBandW(d, 0.1, 0.13, w) + riderBandW(d, -0.13, -0.1, w));
  } else if (p < 5.5) {
    c = mix(uJersey0, uJersey1, smoothstep(0.15, 1.0, t));
  } else if (p < 6.5) {
    vec2 g = vec2(side * 3.2, t * 7.0);
    vec2 cell = fract(g) - 0.5;
    float r = length(cell);
    float w = max(fwidth(r), 1e-4);
    c = mix(c, uJersey1, 1.0 - smoothstep(0.28 - w, 0.28 + w, r));
  } else {
    c = mix(c, uJersey1, riderBand(side, 0.62, 1.38));
    c = mix(c, uJersey2, riderBand(t, 0.86, 0.95) * (1.0 - riderBand(side, 0.62, 1.38)));
  }
  // The zip down the front
  float zip = (1.0 - riderStep(0.016, side)) * riderStep(0.45, t);
  c = mix(c, vec3(0.12), zip * 0.85);
  // Back pockets: three, their elastic tops a darker seam, the cloth
  // below a touch darker where each pocket's mouth stands off the back
  float back = riderStep(1.55, side);
  float pocket = riderBand(t, 0.268, 0.296) + (riderBand(side, 1.68, 1.7) + riderBand(side, 1.86, 1.88)) * riderBand(t, 0.05, 0.28);
  c *= 1.0 - 0.34 * pocket * back;
  c *= 1.0 - 0.1 * back * riderBand(t, 0.2, 0.268) * smoothstep(0.2, 0.268, t);
  // The echo between the shoulder blades: the logo's four colours
  float mark = riderStep(1.87, side);
  c = mix(c, ECHO0, mark * riderBand(t, 0.700, 0.714));
  c = mix(c, ECHO1, mark * riderBand(t, 0.722, 0.736));
  c = mix(c, ECHO2, mark * riderBand(t, 0.744, 0.758));
  c = mix(c, ECHO3, mark * riderBand(t, 0.766, 0.780));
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
  // (Never atan(0, 0): it has no value, and one such pixel is a flare)
  riderSide = atan(abs(vTorso.z) + 1e-6, vTorso.y) / 1.5707963;
  float around = vTorso.z < 0.0 ? -riderSide : riderSide;
  // The hem: cut higher at the front, as a jersey made for the bars is,
  // so it ends on the belly, clear of the crease where a thigh comes up
  float hem = uHem * (1.0 + 0.9 * (1.0 - smoothstep(0.25, 1.0, riderSide)));
  // Each part's dress, blended by how much the fragment is on it
  vec3 torsoColour;
  float torsoFabric;
  if (vTorso.x < hem) {
    torsoColour = uShorts;
    torsoFabric = 1.0;
  } else {
    torsoColour = riderJersey(t, around, riderSide);
    // The hem's gripper
    torsoColour = mix(torsoColour, uJersey2, riderBand(vTorso.x, hem, hem + 0.018) * 0.6);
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
  torsoColour = mix(torsoColour, uJersey2, riderBand(neckD, uNeckR * 0.6, uNeckR + 0.016) * step(hem, vTorso.x));
  vec3 w = vLimb / max(1e-4, vLimb.x + vLimb.y + vLimb.z);
  // Round the hips the jersey's hem crosses from the torso onto the tops
  // of the thighs: there it is drawn from the height up the spine alone,
  // a smooth line, not from which part each triangle belongs to
  // Only on the sides and the back: at the front the hem lies on the
  // belly, and the top of a raised thigh, though higher up the spine
  // than the hem, wears the shorts. It ends on a line, not in a fade:
  // the jersey ran down the thighs in a gradient
  float hip = 1.0 - riderStep(0.11, vLeg);
  float overHem = riderStep(hem, vTorso.x) * hip * smoothstep(0.75, 1.05, riderSide);
  // Where the belly meets a thigh the two parts' shares cross over a few
  // centimetres: the jersey and the shorts are not mixed across them, one
  // ends where the other begins, in the crease
  float both = w.x + w.y;
  float onLeg = riderStep(0.5, w.y / max(both, 1e-4));
  w.y = both * onLeg;
  w.x = both - w.y;
  legColour = mix(legColour, torsoColour, overHem);
  legFabric = mix(legFabric, torsoFabric, overHem);
  // Below the hem the torso wears the shorts, whatever the triangle
  vec3 c = torsoColour * w.x + legColour * w.y + armColour * w.z;
  riderFabric = dot(vec3(torsoFabric, legFabric, armFabric), w);
  riderSkin = w.y * (legFabric < 0.5 ? 1.0 : 0.0) + w.z * (armFabric < 0.5 ? 1.0 : 0.0);
  // A faint knit: cloth is never a flat colour
  if (riderFabric > 0.5) c *= 0.97 + 0.05 * riderNoise(vec2((vLeg + vArm) * 90.0, riderSide * 60.0));
  // Skin is never one colour either: redder over the knees and the
  // elbows, where it is thin over the bone, and faintly mottled
  float joints = w.y * exp(-pow((vLeg - uKnee) / 0.05, 2.0)) + w.z * exp(-pow((vArm - uElbow) / 0.04, 2.0));
  vec3 flush = c * vec3(1.05, 0.86, 0.84);
  float mottle = riderNoise(vec2((vLeg + vArm) * 34.0 + vRest.z * 21.0, vRest.y * 30.0 + vRest.x * 17.0));
  c = mix(c, flush, riderSkin * clamp(joints * 0.55 + (mottle - 0.5) * 0.16, 0.0, 1.0));
  // The relief. Cloth stands a millimetre proud of the skin at each of
  // its ends, the grippers and the cuffs a little more
  float edge = 0.0025;
  float sleeve = 1.0 - smoothstep(uSleeve - edge, uSleeve, vArm);
  float shorts = 1.0 - smoothstep(uShortsEnd - edge, uShortsEnd, vLeg);
  float sock = smoothstep(uSockStart, uSockStart + edge, vLeg);
  riderRelief = 0.0011 * (w.z * sleeve + w.y * (shorts + sock) + w.x);
  riderRelief += 0.0005 * (w.z * sleeve * smoothstep(uSleeve - 0.03, uSleeve - 0.028, vArm)
    + w.y * shorts * smoothstep(uShortsEnd - 0.032, uShortsEnd - 0.03, vLeg));
  // The pockets' mouths and the hem's band on the back
  riderRelief += 0.0006 * w.x * step(hem, vTorso.x) * (smoothstep(1.5, 1.56, riderSide) * (1.0 - smoothstep(0.268, 0.272, t)) + (1.0 - smoothstep(hem + 0.016, hem + 0.018, vTorso.x)));
  // The jersey gathered across the belly and under the arms of a rider
  // bent over the bar: soft folds running round the body
  float gather = w.x * step(hem, vTorso.x) * (1.0 - smoothstep(0.5, 1.25, riderSide)) * smoothstep(0.08, 0.22, t) * (1.0 - smoothstep(0.42, 0.62, t));
  float fold = sin(t * 44.0 + 7.0 * riderNoise(vec2(riderSide * 1.7, t * 5.0)));
  // Sharper valleys than crests, as cloth folds
  fold = 1.0 - 2.0 * pow(clamp(0.5 - 0.5 * fold, 0.0, 1.0), 1.6);
  riderRelief += 0.0022 * gather * fold;
  c *= 1.0 - 0.07 * gather * (0.5 - 0.5 * fold);
  // In a fold less of everything arrives, the sun's light too
  diffuseColor.rgb = c * mix(1.0, vOpen, 0.4);
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
// Shorts' lycra a touch smoother than the jersey's knit, socks the
// roughest; skin soft, its oil a faint broad sheen
roughnessFactor = mix(riderFabric < 1.5 ? 0.8 : riderFabric < 2.5 ? 0.88 : 0.95, 0.6, riderSkin);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  // The knit: a fine weave in the fabric that catches the light, fading
  // out where it would be finer than a pixel; the seams pressed in
  vec2 knitUv = vec2((vLeg + vArm) * 700.0 + riderSide * 90.0, vTorso.x * 700.0 + vRest.z * 300.0);
  float fade = 1.0 - smoothstep(0.3, 1.2, length(fwidth(knitUv)));
  vec2 knit = vec2(riderNoise(knitUv), riderNoise(knitUv + 17.3)) - 0.5;
  float cloth = step(0.5, riderFabric) * (1.0 - riderSkin);
  normal = normalize(normal + vec3(knit * 0.06 * fade * cloth, 0.0));
  // The relief lit: the surface's gradient from its height (Mikkelsen)
  vec3 dpdx = dFdx(-vViewPosition);
  vec3 dpdy = dFdy(-vViewPosition);
  vec2 dh = vec2(dFdx(riderRelief), dFdy(riderRelief));
  vec3 r1 = cross(dpdy, normal);
  vec3 r2 = cross(normal, dpdx);
  float det = dot(dpdx, r1);
  vec3 grad = sign(det) * (dh.x * r1 + dh.y * r2);
  // A triangle smaller than a pixel has no gradient to speak of: its
  // normal is left alone, never normalised from nothing
  vec3 bumped = abs(det) * normal - grad;
  if (dot(bumped, bumped) > 1e-16) normal = normalize(bumped);
}`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
// Fabric is no mirror: a quarter of the skin's reflectance; the sheen
// is the cloth's alone
material.specularColor *= mix(0.25, 1.0, riderSkin);
material.specularF90 = mix(0.3, 1.0, riderSkin);
#ifdef USE_SHEEN
material.sheenColor *= 1.0 - riderSkin;
#endif`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
// Skin's warmth: light that went in and came out reddened
totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.55, 0.45) * 0.07 * riderSkin;
${RIM}`,
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
// A fold sees little of the sky: its shade (see mesher.ts)
reflectedLight.indirectDiffuse *= vOpen;
reflectedLight.indirectSpecular *= vOpen;`,
      );
  };
  material.customProgramCacheKey = () => 'rider-body';
  return material;
}

/** The face: skin, lips, brows, the inside of the ears, stubble or a buzz cut */
export function headMaterial(spec: RiderSpec, k: number) {
  const material = new THREE.MeshPhysicalMaterial({
    // Skin is not shiny: a broad soft highlight, a warm sheen at grazing
    // angles for the light under the surface
    roughness: 0.62,
    metalness: 0,
    sheen: 0.35,
    sheenColor: new THREE.Color(1, 0.76, 0.66),
    sheenRoughness: 0.55,
    // Warm, and a little dimmer: the sky's cool grey on the nose's side
    // read as a smear of make-up
    specularColor: new THREE.Color(1, 0.82, 0.74),
    specularIntensity: 0.8,
  });
  const uniforms = {
    uSkin: { value: colour(spec.skin) },
    uHair: { value: colour(spec.hair.colour) },
    uK: { value: k },
    // Stubble over the jaw and cheeks, and over the upper lip
    uStubble: {
      value: new THREE.Vector2(
        spec.facialHair === 'stubble' || spec.facialHair === 'beard' ? 1 : 0,
        spec.facialHair === 'none' ? 0 : 1,
      ),
    },
    // Hair on the scalp, painted: none when bald; a fade on the sides
    // and back for the short cuts
    uScalp: { value: spec.hair.style === 'bald' ? 0 : 1 },
    uFade: {
      value: ['curly', 'short', 'messy', 'buzz'].includes(spec.hair.style)
        ? 1
        : 0,
    },
    // Under hair with some length the scalp is in its shade: painted
    // darker there, so it never shows lighter between the locks
    uUnder: { value: ['bald', 'buzz'].includes(spec.hair.style) ? 0 : 1 },
    // The mouth: its half-width, the lips' fullness, its height (k = 1)
    uMouth: {
      value: new THREE.Vector3(
        MOUTH_HALF * faceOf(spec.face).mouth,
        faceOf(spec.face).lips,
        MOUTH_Y,
      ),
    },
    // The eyes' opening (see eyeOpening): half its width, the upper and
    // lower lids' heights over the eye's centre, the tilt (k = 1)
    uEye: {
      value: (() => {
        const f = faceOf(spec.face);
        const open = eyeOpening(f);
        return new THREE.Vector4(
          open.half,
          open.upper(0),
          -open.lower(0),
          0.0016 * f.tilt,
        );
      })(),
    },
    // A woman's fuller, winged lashes
    uLash: { value: faceOf(spec.face).lashes },
    // The brows: their thickness and arch
    uBrow: {
      value: new THREE.Vector2(faceOf(spec.face).brow, faceOf(spec.face).arch),
    },
    // The nose: its tip, its base, the width of its tip and wings (k = 1)
    uNose: {
      value: new THREE.Vector3(
        noseOf(faceOf(spec.face)).tip,
        noseOf(faceOf(spec.face)).base,
        faceOf(spec.face).noseTip,
      ),
    },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 region;\nvarying vec4 vRegion;\nvarying vec3 vLocal;\nvarying vec3 vLocalNormal;',
      )
      .replace(
        '#include <begin_vertex>',
        // The head's own normal, before any skinning: its paint is in its frame
        '#include <begin_vertex>\nvRegion = region;\nvLocal = position;\nvLocalNormal = normal;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${COMMON}
varying vec4 vRegion;
varying vec3 vLocal;
varying vec3 vLocalNormal;
uniform vec3 uSkin, uHair;
uniform float uK, uScalp, uFade, uUnder;
uniform vec2 uStubble;
${HAIRLINE_GLSL}
uniform vec3 uMouth, uNose;
uniform vec4 uEye;
uniform float uLash;
uniform vec2 uBrow;
float riderSkin = 1.0;
float riderLash = 0.0;
float riderBrow = 0.0;
float riderUnder = 0.0;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 p = vLocal / uK;
  vec3 c = uSkin;
  // Warmer, rosier cheeks, nose and ears: the blood under thin skin
  float blush = exp(-pow(length(vec2(p.x - 0.075, p.y - 0.05)) / 0.026, 2.0)) * smoothstep(0.02, 0.045, abs(p.z));
  float noseTip = exp(-pow(length(vec2(p.x - 0.119, p.y - 0.047)) / 0.014, 2.0));
  // The ears (vRegion.x) rosier still: thin, the light through them
  c = mix(c, c * vec3(1.05, 0.88, 0.85), clamp(blush * 0.3 + noseTip * 0.85 + vRegion.x * 0.4, 0.0, 1.0));
  // The lips, drawn from the mouth's line: the upper one a bow, the lower
  // one fuller, both soft at the edge where they meet the skin
  {
    float w = uMouth.x;
    float l = uMouth.y;
    float my = uMouth.z;
    float u = clamp(abs(p.z) / w, 0.0, 1.0);
    float bow = -0.0007 * exp(-pow(p.z / 0.0035, 2.0)) + 0.0006 * exp(-pow((abs(p.z) - 0.0048) / 0.0035, 2.0));
    float top = my + (0.0068 * l * pow(1.0 - u * u, 0.8) + bow);
    float bottom = my - 0.0088 * l * pow(1.0 - u * u, 0.85);
    float soft = 0.0007;
    float upper = smoothstep(top + soft, top - soft, p.y) * smoothstep(my - soft, my + soft * 0.3, p.y);
    float lower = smoothstep(bottom - soft, bottom + soft, p.y) * smoothstep(my + soft, my - soft * 0.3, p.y);
    float mask = clamp(upper + lower, 0.0, 1.0) * smoothstep(0.092, 0.098, p.x) * (1.0 - smoothstep(w * 0.92, w * 1.05, abs(p.z)));
    // Warmer, redder than the skin: the upper lip in shade, darker; the
    // lower one fuller, catching the light
    vec3 lip = uSkin * mix(vec3(0.98, 0.7, 0.68), vec3(0.72, 0.48, 0.48), upper);
    c = mix(c, lip, mask * 0.95);
    // The line between them, dark, a little wider at the corners
    float line = (1.0 - smoothstep(0.0, 0.0006 + 0.0003 * u, abs(p.y - my - ${MOUTH_LIFT.toFixed(4)} * u))) * smoothstep(0.098, 0.105, p.x) * (1.0 - smoothstep(w * 0.88, w * 1.04, abs(p.z)));
    c = mix(c, uSkin * vec3(0.3, 0.2, 0.2), line * 0.85);
  }
  // Painted shade where light hardly reaches: the eye sockets under the
  // brow, beside the nose's bridge, under the nose and the lower lip, the
  // jaw's underside. The sculpt is soft; this gives it its depth
  {
    float socket = 0.0;
    float crease = 0.0;
    for (int i = 0; i < 2; i++) {
      vec3 e = vec3(0.0835, 0.088, i == 0 ? 0.035 : -0.035);
      vec3 d = (p - e) / vec3(0.028, 0.02, 0.026);
      // Under the brow, not under the eye: dark rings there read tired
      socket = max(socket, exp(-dot(d, d) * 2.2) * smoothstep(-0.006, 0.004, p.y - e.y));
      // The upper lid's crease: an arc a few millimetres over the opening,
      // the line that gives the eye its shape from a distance
      vec3 q = p - e;
      float r = length(vec2((abs(q.z) - 0.001) / 0.0172, (q.y - 0.0005) / 0.0114));
      // The hollow between the inner corner and the nose's bridge
      float side = e.z > 0.0 ? 1.0 : -1.0;
      vec3 ic = (p - e - vec3(0.004, 0.0, -side * 0.02)) / vec3(0.008, 0.009, 0.006);
      socket = max(socket, exp(-dot(ic, ic)) * 0.9);
      // Over the lid only: down past the corners it read as a streak
      crease = max(crease, (1.0 - smoothstep(0.0, 0.12, abs(r - 1.0))) * smoothstep(0.002, 0.005, q.y) * smoothstep(0.0, 0.006, q.x) * (1.0 - smoothstep(0.011, 0.016, abs(q.z))));
    }
    c *= 1.0 - 0.24 * crease;
    float underNose = exp(-pow(length(vec2(p.x - 0.116, (p.y - uMouth.z - 0.018) * 1.6)) / 0.012, 2.0)) * (1.0 - smoothstep(0.008, 0.016, abs(p.z)));
    float underLip = exp(-pow(length(vec2(p.x - 0.1, p.y - uMouth.z + 0.012)) / 0.007, 2.0)) * (1.0 - smoothstep(0.01, 0.018, abs(p.z)));
    float underJaw = smoothstep(0.0, -0.025, p.y - 0.25 * p.x) * smoothstep(-0.02, 0.03, p.x);
    c *= 1.0 - 0.3 * socket - 0.12 * underNose - 0.14 * underLip - 0.3 * underJaw;
    // The face's planes, as a painter blocks them in: what turns to the
    // side in a half tone (the temples, the cheeks under the bones, the
    // jaw's sides, the nose's sides), what faces forward lit (the
    // forehead's middle, the bridge, the cheekbones' tops, the chin)
    vec3 n = normalize(vLocalNormal);
    float face = smoothstep(0.0, 0.05, p.x) * smoothstep(-0.03, 0.0, p.y);
    float turned = smoothstep(0.35, 0.85, abs(n.z)) * face;
    float noseSide = smoothstep(0.25, 0.7, abs(n.z)) * smoothstep(0.095, 0.105, p.x) * (1.0 - smoothstep(0.012, 0.02, abs(p.z))) * smoothstep(0.035, 0.05, p.y) * (1.0 - smoothstep(0.09, 0.1, p.y));
    float lit = 0.0;
    lit += exp(-pow(length(vec2(p.y - 0.135, p.z) / vec2(0.03, 0.03)), 2.0)) * smoothstep(0.05, 0.08, p.x);
    lit += exp(-pow(length(vec2(p.y - 0.075, p.z) / vec2(0.022, 0.005)), 2.0)) * smoothstep(0.1, 0.11, p.x);
    lit += 0.4 * exp(-pow(length(vec2(p.y - 0.07, abs(p.z) - 0.042) / vec2(0.016, 0.014)), 2.0)) * smoothstep(0.06, 0.08, p.x);
    lit += exp(-pow(length(vec2(p.y + 0.004, p.z) / vec2(0.008, 0.014)), 2.0)) * smoothstep(0.09, 0.1, p.x);
    c *= 1.0 - 0.05 * turned - 0.14 * noseSide;
    c *= 1.0 + 0.14 * clamp(lit, 0.0, 1.0);
    // A key light painted in, from above and in front, as a portrait is
    // lit: whatever faces down (under the brows, the nose, the lower lip,
    // the jaw) in shade, whatever faces up and forward lit, whatever the
    // light of the scene. What gives the face its planes
    float key = n.y * 0.65 + n.x * 0.45 - abs(n.z) * 0.15;
    c *= mix(0.74, 1.07, smoothstep(-0.45, 0.6, key));
    // The lower lid's bulge faces down: lifted, so the eyes never look
    // ringed with tiredness
    float bags = exp(-pow((p.y - 0.074) / 0.007, 2.0) - pow((abs(p.z) - 0.035) / 0.016, 2.0)) * smoothstep(0.07, 0.085, p.x);
    c *= 1.0 + 0.12 * bags;
  }
  // The nostrils, under the nose: soft dark ovals either side of the
  // columella, seen from below and barely from the front; and the crease
  // round the back of each wing, where it leaves the cheek
  {
    float nt = uNose.z;
    // Only on the nose's underside: the lips below reach as far forward
    float under = smoothstep(uNose.y + 0.006, uNose.y + 0.0025, p.y) * smoothstep(uNose.y - 0.004, uNose.y - 0.001, p.y);
    vec2 n = vec2((p.x - uNose.x + 0.0068) / 0.0058, (abs(p.z) - 0.0062 * nt) / 0.0036);
    float nostril = (1.0 - smoothstep(0.45, 1.0, length(n))) * under;
    c = mix(c, uSkin * vec3(0.26, 0.16, 0.15), nostril * 0.92);
    vec2 w = vec2((p.x - uNose.x + 0.0115) / 0.0068, (p.y - uNose.y - 0.0062) / 0.006);
    float ring = 1.0 - smoothstep(0.0, 0.22, abs(length(w) - 1.0));
    float crease = ring * smoothstep(uNose.x - 0.0105, uNose.x - 0.0125, p.x) * smoothstep(0.006 * nt, 0.009 * nt, abs(p.z)) * smoothstep(0.022, 0.016, abs(p.z));
    c *= 1.0 - 0.22 * crease;
  }
  // The lash line, painted on the upper lid's edge as an artist inks it:
  // thin at the inner corner, thicker outwards, flicking past the outer
  // corner. What gives the eye its shape and its look from a distance
  {
    float t = (abs(p.z) - 0.035) / uEye.x;
    float tc = clamp(t, -1.0, 1.0);
    float edge = 0.088 + uEye.y * pow(max(0.0, 1.0 - tc * tc), 0.7) * (1.0 - 0.18 * tc) + uEye.w * tc;
    float wing = max(0.0, t - 1.0);
    edge += wing * (0.006 + 0.004 * uLash);
    // Only a woman's lashes flick on past the corner
    float past = mix(0.88, 0.98 + 0.06 * uLash, uLash);
    // The lid's own rim hides its first two millimetres
    float width = (0.0009 + (0.0008 + 0.0006 * uLash) * smoothstep(-0.6, 0.9, t)) * (1.0 - 0.75 * smoothstep(0.95, 1.12 + 0.12 * uLash, t));
    float d = p.y - edge + 0.0014;
    float lash = smoothstep(-0.0016, -0.0008, d) * (1.0 - smoothstep(width - 0.0003, width + 0.0002, d));
    lash *= smoothstep(-0.95, -0.82, t) * (1.0 - smoothstep(past, past + 0.07, t)) * smoothstep(0.075, 0.085, p.x);
    c = mix(c, mix(uSkin * 0.08, uHair * 0.2, 0.4), lash * 0.95);
    riderLash = lash;
  }
  // The brows, painted as hairs: a band over each eye from beside the
  // bridge to past the outer corner, thick at the head, arching two thirds
  // out and thinning to a tail. Its hairs stand up at the inner end and lie
  // outwards along the rest; their tips make the edges, soft above and
  // crisper below
  {
    float t = (abs(p.z) - 0.013) / 0.054;
    float rise = t < 0.62 ? sin(1.5708 * max(t, 0.0) / 0.62) : 1.0 - 1.5 * pow((t - 0.62) / 0.38, 1.4);
    float centre = 0.1035 + 0.0015 * uLash + 0.0042 * (0.4 + 0.6 * uBrow.y) * rise;
    float thick = uBrow.x * (0.0034 + 0.0008 * smoothstep(0.0, 0.3, t) - 0.0025 * smoothstep(0.45, 1.0, t));
    float along = t * 0.054;
    float across = p.y - centre;
    // The hairs' slant, from upright at the head to nearly level
    float a = mix(1.35, 0.22, smoothstep(0.0, 0.4, t));
    float s = along * sin(a) - across * cos(a);
    float u = along * cos(a) + across * sin(a);
    float hairs = riderNoise(vec2(s * 2600.0, u * 260.0));
    float tips = riderNoise(vec2(s * 1800.0, 7.0));
    float d = across / max(thick, 1e-4);
    // Above, the tips straggle; below, the line is cleaner
    float reach = d > 0.0 ? 0.75 + 0.5 * tips : 0.9 + 0.2 * tips;
    float body = 1.0 - smoothstep(reach - 0.25, reach, abs(d));
    float ends = smoothstep(-0.03, 0.12 + 0.1 * tips, t) * (1.0 - smoothstep(0.86 + 0.08 * tips, 1.0, t));
    float brow = body * ends * smoothstep(0.05, 0.065, p.x) * (0.92 + 0.2 * hairs);
    // A little warmer than the hair: fair brows read taupe, not olive
    vec3 tone = mix(uHair * 0.42 * vec3(1.0, 0.9, 0.84), vec3(0.03, 0.024, 0.02), 0.5) * (0.75 + 0.5 * hairs);
    c = mix(c, tone, clamp(brow, 0.0, 1.0) * 0.96);
    riderBrow = clamp(brow, 0.0, 1.0);
  }
  // Brows, the ears' bowls, lashes: blended in by their weights
  // Brows darker than the hair, never washed out on fair hair
  c = mix(c, mix(uHair * 0.6, vec3(0.045, 0.035, 0.03), 0.35), vRegion.y);
  riderSkin = 1.0 - vRegion.y - vRegion.w - riderLash - riderBrow;
  // The ears' bowls and the lower lid's rim: skin in shade, rosier
  c = mix(c, uSkin * vec3(0.7, 0.56, 0.54), vRegion.z);
  c = mix(c, mix(uSkin * 0.08, uHair * 0.2, 0.4), vRegion.w);
  // Stubble, and under a beard the skin it grows from: dots of cropped
  // hair over where a beard grows (the same lines as facialHairCards:
  // from the sideburns along the cheeks to the moustache, under the jaw
  // to the throat), soft at its edges; the upper lip's band apart
  {
    // A ragged, soft edge up the cheeks: stubble thins out, it does not
    // stop on a line
    float jag = (riderNoise(vec2(p.z * 220.0, p.y * 220.0 + p.x * 160.0)) - 0.5) * 0.012;
    float cheek = smoothstep(-0.004, 0.02, 0.106 - 0.7 * p.x - p.y + jag);
    float ear = smoothstep(0.0, 0.006, p.x - 0.002 + 0.35 * (p.y - 0.05) + jag);
    float throat = smoothstep(-0.004, 0.014, p.y + 0.045 + 0.5 * (p.x - 0.05));
    float face = cheek * ear * throat;
    float u = abs(p.z) / uMouth.x;
    float band = smoothstep(uMouth.z + 0.0045, uMouth.z + 0.0075, p.y) * smoothstep(uMouth.z + 0.018, uMouth.z + 0.014, p.y - 0.0055 * u * u) * smoothstep(0.094, 0.102, p.x) * (1.0 - smoothstep(1.1, 1.4, u));
    // Clear of the lips
    float lips = 1.0 - smoothstep(0.0, 0.002, -abs(p.y - uMouth.z) + 0.0062) * (1.0 - smoothstep(0.9, 1.05, u)) * smoothstep(0.095, 0.1, p.x);
    float dots = riderNoise(p.xz * 2600.0 + p.y * 1900.0);
    float amount = max(face * uStubble.x, band * uStubble.y) * lips;
    float patchy = 0.75 + 0.25 * riderNoise(p.zy * 160.0 + p.x * 90.0);
    c = mix(c, uHair * (0.35 + 0.3 * dots), amount * patchy * (0.45 + 0.35 * dots));
  }
  // The scalp above the hairline, cropped hair painted on it: crisp along
  // the forehead and the temples' corners; for a fade, thinning down the
  // sides and the back to bare skin above the ears and at the nape. Under
  // longer hair it keeps any gap between the locks from showing skin
  {
    vec2 hl = riderHairline(p);
    float a = atan(abs(p.z), p.x + 0.004);
    // The edge's own hairs: a ragged line, never a ruled one
    float jag = (riderNoise(vec2(a * 160.0, p.y * 700.0)) - 0.5) * 0.003;
    // Soft at the sides and the back, where clippers taper it
    float sides = smoothstep(0.95, 1.35, a) * max(uFade, 0.5);
    float soft = 0.0018 + 0.01 * sides;
    float edge = smoothstep(hl.x - soft * 0.3, hl.x + soft, p.y + jag);
    float rise = smoothstep(hl.x, max(hl.y - 0.012, hl.x + 0.002), p.y);
    float density = edge * mix(1.0, 0.3 + 0.7 * sqrt(rise), uFade);
    float dots = riderNoise(p.xz * 2600.0 + p.y * 1700.0);
    vec3 cropped = uHair * (0.42 + 0.3 * dots);
    float deep = mix(edge, smoothstep(hl.y - 0.008, hl.y + 0.014, p.y), uFade);
    // Deep under the hair: the shade between its locks, solid
    float under = uUnder * deep;
    riderUnder = under * uScalp;
    // As dark as the hair's own roots, not darker: on fair hair a
    // darker scalp showed through as olive patches
    cropped = mix(cropped, uHair * vec3(0.32, 0.29, 0.27), under);
    c = mix(c, cropped, clamp(density * (0.88 + 0.2 * dots) + under, 0.0, 1.0) * uScalp * (1.0 - vRegion.x));
  }
  // The brows' hairs: strokes along them, lighter and darker
  c *= 1.0 - vRegion.y * 0.25 * riderNoise(vec2(p.z * 1400.0, p.y * 300.0));
  diffuseColor.rgb = c;
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
// Hair and lashes are matt, not skin
roughnessFactor = mix(roughnessFactor, 0.95, clamp(vRegion.y + vRegion.w + riderLash + riderBrow + riderUnder, 0.0, 1.0));`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
// The scalp under hair is the hair's shade, with no skin's shine: its
// sheen showed pale between the locks
material.specularColor *= 1.0 - riderUnder;
material.specularF90 *= 1.0 - riderUnder;
#ifdef USE_SHEEN
material.sheenColor *= 1.0 - riderUnder;
#endif`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.7, 0.6) * 0.05 * riderSkin;`,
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
        `#include <common>\n${COMMON}\nvarying vec3 vEye;\nuniform vec3 uIris;\nfloat riderGlint = 0.0;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  float a = acos(clamp(vEye.x, -1.0, 1.0));
  float w = max(fwidth(a), 1e-4);
  vec3 sclera = vec3(0.85, 0.83, 0.81);
  // Fibres radiating in the iris, a lighter ring round the pupil, a dark
  // limbal ring at its rim: what makes an iris read from a distance
  float spin = atan(vEye.z, vEye.y);
  // A large iris, as stylised faces have: it fills the opening's height
  vec3 iris = uIris * (0.62 + 0.32 * riderNoise(vec2(spin * 11.0, a * 34.0)));
  iris = mix(iris, uIris * 1.25 + 0.02, smoothstep(0.34, 0.21, a) * 0.35);
  iris = mix(iris, uIris * 0.25, smoothstep(0.5, 0.6, a));
  vec3 c = mix(iris, sclera, smoothstep(0.6 - w, 0.6 + w, a));
  c = mix(vec3(0.012), c, smoothstep(0.21 - w, 0.21 + w, a));
  // The sclera greys towards its edges, never a flat white
  c *= 1.0 - 0.32 * smoothstep(0.7, 1.25, a);
  // The upper lid's shadow over the eye, the corners' too: no eye is
  // evenly lit
  float lid = smoothstep(0.1, 0.5, vEye.y);
  float corners = smoothstep(0.5, 0.85, abs(vEye.z));
  c *= 1.0 - 0.45 * lid - 0.3 * corners;
  diffuseColor.rgb = c;
  // A catchlight, the same on both eyes: what makes an eye look alive
  float glint = smoothstep(0.9955, 0.998, dot(vEye, normalize(vec3(0.93, 0.3, 0.2))));
  riderGlint = glint;
}`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(riderGlint) * 1.6;',
      );
  };
  material.customProgramCacheKey = () => 'rider-eye';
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
        '#include <common>\nattribute vec4 region;\nvarying vec4 vRegion;\nvarying vec3 vLocal;\nvarying vec3 vLocalNormal;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvRegion = region;\nvLocal = position;\nvLocalNormal = objectNormal;',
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
    .map((_, i) =>
      // The hand's bare skin comes as a smooth field: cut at its middle,
      // the glove's edge is a crisp, straight line across the triangles
      key === 'hand' && i === 0
        ? `c = mix(c, uColours[1], riderStep(0.5, vRegion.x));`
        : `c = mix(c, uColours[${i + 1}], vRegion.${'xyzw'[i]});`,
    )
    .join('\n  ')}
  diffuseColor.rgb = c;
}`,
      );
  };
  material.customProgramCacheKey = () =>
    `rider-region-${key}-${colours.length}`;
  return material;
}

/**
 * Lenses: a mirror coating over a dark tint, the sky and the studio in
 * them, iridescent at an angle; darker towards the top (the geometry's
 * vertex colours carry the gradient)
 */
export function lensMaterial(hex: number) {
  // The tint is the mirror's colour: a coloured metal, its reflections
  // tinted; a thin clearcoat gives the white glints on top
  return new THREE.MeshPhysicalMaterial({
    color: colour(hex).multiplyScalar(1.3),
    // The mirror's colour glows a little: in a dim studio a pure metal
    // would only show what it reflects
    emissive: colour(hex).multiplyScalar(0.18),
    vertexColors: true,
    metalness: 0.7,
    roughness: 0.06,
    clearcoat: 0.6,
    clearcoatRoughness: 0.03,
    iridescence: 0.25,
    iridescenceIOR: 1.6,
    iridescenceThicknessRange: [300, 480],
    envMapIntensity: 1.5,
  });
}

/**
 * A helmet: the shell glossy (or the cap's cotton matte), the foam inside
 * and the straps dull, with no clearcoat on them
 */
export function helmetMaterial(
  colours: number[],
  options: THREE.MeshPhysicalMaterialParameters,
  stripe: { colour: number; width: number },
) {
  const material = regionMaterial(colours, options, 'helmet-v2', stripe);
  const base = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    base.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.9, clamp(vRegion.y + vRegion.z, 0.0, 1.0));`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
material.clearcoat *= 1.0 - clamp(vRegion.y + vRegion.z, 0.0, 1.0);
#endif`,
      );
  };
  return material;
}

/**
 * The road shoe, painted from its own shape so every edge is crisp: the
 * heel counter and a sweep up the outer side to the dial in the accent
 * colour, the closure flap's edge across the instep, perforated panels,
 * a reflective tab at the heel, the lined collar; the sole in carbon with
 * an accent line along its rim; the dials, wires, cleat and pad dark. In
 * the shoe's frame: x forward, y up, z out (the `side` attribute turns
 * it for the right shoe, so the outer side is painted on both).
 */
export function shoeMaterial(spec: RiderSpec, soleTop: number, s: number) {
  // Microfibre upper: satin rather than glossy, a thin clear coat
  const material = new THREE.MeshPhysicalMaterial({
    roughness: 0.5,
    clearcoat: 0.25,
    clearcoatRoughness: 0.4,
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
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 region;
attribute float side;
varying vec4 vRegion;
varying vec3 vLocal;
varying vec3 vLocalNormal;
varying float vSide;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vRegion = region;
vLocal = position;
vLocalNormal = normal;
vSide = side;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${COMMON}
varying vec4 vRegion;
varying vec3 vLocal;
varying vec3 vLocalNormal;
varying float vSide;
uniform vec3 uUpper, uAccent, uSole;
uniform float uSoleTop, uS;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  // In the shoe's own frame, for a 1.78 m rider: x forward, y up, z out
  vec3 p = vLocal / uS;
  float pz = p.z * sign(vSide);
  // Height over the sole's top, which springs up under the toe
  float spring = clamp((p.x - 0.13) / 0.085, 0.0, 1.0);
  float h = p.y - uSoleTop / uS - 0.014 * spring * spring;
  vec3 c = uUpper;
  // Perforated panels over the toes and on both sides of the midfoot:
  // fine and faint, from a metre away a texture rather than dots
  vec2 cell = fract(vec2(p.x * 320.0, p.z * 320.0 + step(0.5, fract(p.x * 160.0)) * 0.5)) - 0.5;
  float hole = 1.0 - smoothstep(0.18, 0.3, length(cell));
  float toes = riderBand(p.x, 0.142, 0.205) * riderStep(0.016, h);
  vec2 sideCell = fract(vec2(p.x * 260.0, p.y * 260.0 + step(0.5, fract(p.x * 130.0)) * 0.5)) - 0.5;
  float sideHole = 1.0 - smoothstep(0.18, 0.3, length(sideCell));
  float vent = riderBand(p.x, 0.07, 0.11) * riderBand(h, 0.012, 0.03) * riderStep(0.02, abs(p.z));
  c *= 1.0 - 0.18 * max(hole * toes, sideHole * vent);
  // The closure flap from the outer side, its edge across the instep,
  // stitched, and its faint shadow on the tongue under it
  float edge = -0.011 + 0.07 * (p.x - 0.05);
  float instep = riderBand(p.x, 0.012, 0.15) * riderStep(0.02, h);
  float flapLine = riderBand(pz, edge - 0.0007, edge + 0.0007) * instep;
  float flapShade = riderBand(pz, edge - 0.005, edge) * instep * smoothstep(edge - 0.005, edge, pz);
  float flapStitch = riderBand(pz, edge + 0.0025, edge + 0.0033) * instep * step(0.5, fract(p.x * 420.0));
  c *= 1.0 - 0.45 * flapLine - 0.14 * flapShade - 0.2 * flapStitch;
  // The heel counter, its edge rising towards the back, and a sweep up
  // the outer side from the sole to the upper dial, both in the accent
  float counterEdge = -0.024 - 0.32 * h;
  float counter = (1.0 - riderStep(counterEdge, p.x)) * (1.0 - riderStep(0.072, h));
  float u = p.x + 0.85 * h;
  float sweep = riderBand(u, 0.098 - 0.06 * h, 0.12 - 0.12 * h) * riderStep(0.006, pz) * (1.0 - riderStep(0.064, h));
  float sweepIn = riderBand(u, 0.104, 0.11) * riderStep(0.006, -pz) * (1.0 - riderStep(0.045, h));
  c = mix(c, uAccent, max(max(counter, sweep), sweepIn));
  float seams = riderBand(p.x, counterEdge + 0.0025, counterEdge + 0.0032) + riderBand(u, 0.1225 - 0.12 * h, 0.1232 - 0.12 * h) * riderStep(0.006, pz);
  c *= 1.0 - 0.22 * seams * step(0.5, fract((p.y + p.x) * 420.0)) * (1.0 - riderStep(0.07, h));
  // A reflective tab up the back of the heel
  float tab = riderBand(p.z, -0.0065, 0.0065) * riderBand(h, 0.034, 0.068) * (1.0 - riderStep(-0.05, p.x));
  c = mix(c, vec3(0.78, 0.8, 0.82), tab);
  // Inside the collar: dark padded mesh, where the surface faces in
  vec2 q = vec2((p.x + 0.014) / 0.042, p.z / 0.029);
  // In the geometry's own frame: the right shoe's normals turned with it
  vec2 nh = vLocalNormal.xz;
  float inward = -dot(nh, normalize(q + 1e-5)) / max(length(nh), 1e-4);
  float lining = smoothstep(0.1, 0.35, inward) * (1.0 - smoothstep(1.2, 1.45, length(q))) * smoothstep(0.035, 0.05, h);
  c = mix(c, vec3(0.045, 0.047, 0.055), lining);
  // The sole: carbon twill under a clear coat, an accent line on its rim
  float twill = step(0.5, fract((p.x + p.z) * 240.0 + 0.5 * step(0.5, fract((p.x - p.z) * 240.0))));
  float dark = 1.0 - smoothstep(0.15, 0.4, dot(uSole, vec3(0.3, 0.59, 0.11)));
  vec3 sole = uSole * (1.0 + dark * (0.25 * twill - 0.1));
  sole = mix(sole, uAccent, riderBand(h, 0.0003, 0.0019));
  c = mix(c, sole, vRegion.y);
  // Hardware: the dials and wires, the guides and pad dark; the cleat
  // a lighter grey; its bolts bare metal; the dials' caps in the accent
  float metal = vRegion.x * vRegion.z;
  float cleat = riderBand(p.x, 0.05, 0.17) * (1.0 - riderStep(-0.008, h));
  vec3 hardware = mix(vec3(0.05, 0.052, 0.058), vec3(0.17, 0.175, 0.185), cleat);
  c = mix(c, hardware, vRegion.z * (1.0 - metal));
  c = mix(c, vec3(0.72, 0.73, 0.75), metal);
  c = mix(c, uAccent, vRegion.x * (1.0 - vRegion.z));
  diffuseColor.rgb = c;
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.32, vRegion.y);
roughnessFactor = mix(roughnessFactor, 0.28, vRegion.x * vRegion.z);`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
metalnessFactor = vRegion.x * vRegion.z;`,
      );
  };
  return material;
}
