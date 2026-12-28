import * as THREE from 'three';

import { SHOE_COLLAR } from './extremities';
import {
  COMMON,
  FLESH,
  RIM,
  colour,
  skinColour as paleSkin,
  wordmark,
} from './materials';
import {
  type HairModel,
  bodyMeta,
  hairModel,
  peopleMap,
  sexOf,
} from './people';
import type { JerseyPattern, RiderSpec } from './spec';

/**
 * The people's materials. Their relief (the seams, the pockets, the
 * muscles' soft edges and the pores) and their shade are
 * baked in maps; their colours are painted here, from where each point is
 * on the standing body, so every choice in the garage is a uniform, never
 * a new mesh or a new image.
 *
 * A skin map holds how much lighter, darker or redder than the whole each
 * point of a real skin is, halved: times the rider's own skin.
 */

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

/**
 * A relief map's normal and shade, where the mesh has no tangents: the
 * surface's own are worked out from how the map runs across the screen
 */
const RELIEF = /* glsl */ `
uniform sampler2D uRelief;
varying vec2 vMap;
vec3 riderBump(vec3 n, vec2 xy) {
  vec3 q0 = dFdx(-vViewPosition);
  vec3 q1 = dFdy(-vViewPosition);
  vec2 st0 = dFdx(vMap);
  vec2 st1 = dFdy(vMap);
  vec3 q1p = cross(q1, n);
  vec3 q0p = cross(n, q0);
  vec3 t = q1p * st0.x + q0p * st1.x;
  vec3 b = q1p * st0.y + q0p * st1.y;
  float d = max(dot(t, t), dot(b, b));
  // (A folded hem has no room of its own on the map: no relief there)
  if (d <= 0.02 * dot(q0, q0) * dot(q1, q1)) return n;
  float k = inversesqrt(d);
  float z = sqrt(max(0.05, 1.0 - dot(xy, xy)));
  return normalize(t * (xy.x * k) + b * (xy.y * k) + n * z);
}
`;

/**
 * A rider's skin: a fair one warmed and tanned by the days out, a dark one
 * less vivid than its swatch, which the sun would turn to orange
 */
const skinColour = (hex: number) => {
  const c = paleSkin(hex);
  const l = 0.3 * c.r + 0.59 * c.g + 0.11 * c.b;
  const fair = THREE.MathUtils.smoothstep(l, 0.15, 0.6);
  c.lerp(
    new THREE.Color().setRGB(l * 1.25, l * 0.93, l * 0.8),
    0.6 * (1 - fair),
  );
  return c.multiply(new THREE.Color().setRGB(1, 0.92, 0.9).lerp(TAN, fair));
};
const TAN = new THREE.Color().setRGB(0.82, 0.62, 0.56);

/** A rider's hair: the swatch less vivid, nearer a real head's browns */
const hairColour = (hex: number) => {
  const c = colour(hex);
  const l = 0.3 * c.r + 0.59 * c.g + 0.11 * c.b;
  c.lerp(new THREE.Color().setRGB(l * 1.15, l * 0.9, l * 0.6), 0.35);
  // Fair hair in full sun: never paler than a white cloth, its strands told
  return c.multiplyScalar(Math.min(1, 0.45 / Math.max(c.r, c.g, c.b)));
};

/** Brows are darker than the hair, and browner than ink */
const browColour = (hex: number) =>
  hairColour(
    new THREE.Color(hex).lerp(new THREE.Color(0x3a2010), 0.45).getHex(),
  ).multiplyScalar(0.8);

const NEUTRAL: [number, number, number, number] = [128, 128, 255, 255];
/** Half, as an sRGB image writes it */
const HALF: [number, number, number, number] = [188, 188, 188, 255];

/** How each hand holds: 0 a hood, 1 the bar, left and right */
export interface BodyLook {
  material: THREE.MeshPhysicalMaterial;
  onBar: THREE.Vector2;
  /** The waist's folds, bent over the bike: 1, stood up: near none */
  bent: { value: number };
}

/** The body's material: skin and kit */
export function bodyMaterial(spec: RiderSpec): BodyLook {
  const sex = sexOf(spec.face);
  const { joints } = bodyMeta(sex);
  const at = (name: string) => new THREE.Vector3(...joints[name].stand);
  const [hip, knee, ankle] = ['thighL', 'shinL', 'footL'].map(at);
  const [shoulder, elbow, wrist] = ['upperL', 'foreL', 'handL'].map(at);
  const arm = shoulder.distanceTo(elbow) + elbow.distanceTo(wrist);
  // Cloth is matte: a broad, soft sheen where it turns away from the eye
  const material = new THREE.MeshPhysicalMaterial({
    roughness: 0.85,
    metalness: 0,
    sheen: 0.45,
    sheenRoughness: 0.6,
    sheenColor: new THREE.Color(0.42, 0.42, 0.46),
  });
  const onBar = new THREE.Vector2();
  const bent = { value: 1 };
  const uniforms = {
    uSkin: { value: skinColour(spec.skin) },
    uJersey0: { value: colour(spec.jersey.primary) },
    uJersey1: { value: colour(spec.jersey.secondary) },
    uJersey2: { value: colour(spec.jersey.accent) },
    uPattern: { value: PATTERNS.indexOf(spec.jersey.pattern) },
    uShorts: { value: colour(spec.shorts.colour) },
    uShortsAccent: { value: colour(spec.shorts.accent) },
    uSock: { value: colour(spec.socks.colour) },
    uSockAccent: { value: colour(spec.socks.accent) },
    uGlove: { value: colour(spec.gloves?.colour ?? 0) },
    // The left limbs' joints, standing; the right ones mirror them
    uHip: { value: hip },
    // Where the collar was cut, on the middle line: forward, up
    uCollar: {
      value: new THREE.Vector2(
        joints.neck.stand[0],
        joints.neck.stand[1] + (sex === 'm' ? 0.026 : 0.042),
      ),
    },
    uShoulder: { value: shoulder },
    uElbow: { value: elbow },
    uWrist: { value: wrist },
    /** Along the arm from the shoulder: the elbow, the sleeves' end, m */
    uSleeve: {
      value: new THREE.Vector2(
        shoulder.distanceTo(elbow),
        spec.jersey.long ? arm - 0.018 : shoulder.distanceTo(elbow) * 0.7,
      ),
    },
    // Heights: where the shorts end, where the socks begin
    uShortsEnd: {
      value:
        spec.shorts.style === 'knickers'
          ? knee.y - 0.1
          : hip.y - (hip.y - knee.y) * 0.85,
    },
    uSockTop: {
      value: ankle.y + { high: 0.19, mid: 0.115, low: 0.05 }[spec.socks.length],
    },
    // (Where the modelled one ends)
    uSockEnd: { value: ankle.y + 0.115 },
    // The shoe's collar, over the ankle: its height off the ground barefoot
    // (the sole's top is 6 mm up) is the shoe's
    uAnkle: { value: new THREE.Vector2(ankle.x, SHOE_COLLAR + 0.006) },
    // Slim to sturdy: the body fills out along its normals
    uFill: { value: (spec.build - 0.45) * 0.02 },
    uOnBar: { value: onBar },
    uBent: bent,
    uMark: { value: wordmark() },
    uRelief: peopleMap(`body-${sex}-relief`, NEUTRAL),
    uSkinMap: peopleMap(`body-${sex}-skin`, HALF, true),
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 garment;
attribute vec3 apose;
attribute vec3 onBar;
attribute vec3 onBarNormal;
uniform vec2 uOnBar;
uniform float uFill, uSockTop, uSockEnd;
varying vec2 vMap;
varying vec3 vStand;
varying float vGarment;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
float holds = apose.z > 0.0 ? uOnBar.x : uOnBar.y;
objectNormal = normalize(objectNormal + onBarNormal * 2.0 * holds);`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vMap = uv;
vStand = apose;
vGarment = garment.w;
transformed += onBar * holds;
// Bare above a low sock: the leg's own size there, not the sock's
// (its top drawn in further, under the skin of the leg it meets)
transformed -= objectNormal * (0.0016 + 0.004 * smoothstep(uSockEnd - 0.024, uSockEnd - 0.01, apose.y)) * step(2.5, garment.w) * step(garment.w, 3.5) * step(uSockTop, apose.y) * step(uSockTop, uSockEnd - 0.02);
// Not the hands, the feet, nor the neck, where it meets the head
transformed += objectNormal * uFill * smoothstep(0.1, 0.5, apose.y) * (1.0 - smoothstep(0.42, 0.5, abs(apose.z))) * (1.0 - smoothstep(1.4, 1.5, apose.y));`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${COMMON}
${RELIEF}
varying vec3 vStand;
varying float vGarment;
uniform vec3 uSkin, uJersey0, uJersey1, uJersey2, uShorts, uShortsAccent, uSock, uSockAccent, uGlove;
uniform vec3 uHip, uShoulder, uElbow, uWrist;
uniform vec2 uSleeve, uCollar, uAnkle;
uniform float uPattern, uShortsEnd, uSockTop, uSockEnd, uBent;
uniform sampler2D uMark, uSkinMap;
float riderSkin = 0.0;
float riderShade = 1.0;
vec2 riderKnit = vec2(0.0);
float riderFlat = 0.0;
// The logo's four colours, the echo on the back
const vec3 ECHO0 = vec3(0.156, 0.533, 0.972);
const vec3 ECHO1 = vec3(0.631, 0.187, 0.930);
const vec3 ECHO2 = vec3(1.0, 0.262, 0.107);
const vec3 ECHO3 = vec3(0.072, 1.0, 0.397);
// The jersey's pattern at a height t (0 the hips, 1 the shoulders) and
// round the body: side from 0 (the front) to 2 (the back), a the same,
// signed (left positive). Everything but the sash is drawn from side: it
// is continuous down the back, where a jumps from 2 to -2
vec3 riderJersey(float t, float a, float side, float lat) {
  float p = uPattern;
  vec3 c = uJersey0;
  if (p < 0.5) {
  } else if (p < 1.5) {
    c = mix(c, uJersey1, riderBand(t, 0.48, 0.66));
    c = mix(c, uJersey2, riderBand(t, 0.455, 0.48) + riderBand(t, 0.66, 0.685));
  } else if (p < 2.5) {
    c = mix(c, uJersey1, riderStep(0.5, fract(min(abs(lat), 0.155) * 11.0 + 0.25)));
  } else if (p < 3.5) {
    // (None over the shoulders, where a height is a patch, not a hoop)
    c = mix(c, uJersey1, riderStep(0.5, fract(t * 4.5)) * step(t, 0.78));
  } else if (p < 4.5) {
    float d = t - 0.62 + a * 0.32;
    float w = max(fwidth(t) + fwidth(side) * 0.32, 1e-4);
    c = mix(c, uJersey1, riderBandW(d, -0.1, 0.1, w));
    c = mix(c, uJersey2, riderBandW(d, 0.1, 0.13, w) + riderBandW(d, -0.13, -0.1, w));
  } else if (p < 5.5) {
    c = mix(uJersey0, uJersey1, smoothstep(0.15, 1.0, t));
  } else if (p < 6.5) {
    vec2 g = vec2(lat * 2.0, t) * 9.0 + 0.5;
    vec2 cell = fract(g) - 0.5;
    float r = length(cell);
    float w = max(fwidth(r), 1e-4);
    c = mix(c, uJersey1, (1.0 - smoothstep(0.28 - w, 0.28 + w, r)) * (1.0 - riderBand(side, 0.86, 1.14)));
  } else {
    c = mix(c, uJersey1, riderBand(side, 0.62, 1.38));
    c = mix(c, uJersey2, riderBand(t, 0.86, 0.95) * (1.0 - riderBand(side, 0.62, 1.38)));
  }
  // The side panels: a mesh, a shade darker, from the armpit to the waist
  float narrow = 0.17 - 0.07 * smoothstep(0.75, 0.2, t);
  c *= 1.0 - 0.16 * riderBand(side, 1.0 - narrow, 1.0 + narrow) * (1.0 - riderStep(0.86, t));
  // A reflective tab on the middle pocket
  float back = step(1.0, side);
  c = mix(c, vec3(0.72, 0.75, 0.78), back * riderBand(abs(lat), -1.0, 0.012) * riderBand(t, 0.27, 0.33));
  // The name across the shoulders and the chest, in what reads on the
  // cloth; the echo, the logo's four colours, over it on the back
  float light = dot(c, vec3(0.3, 0.59, 0.11));
  vec3 ink = light > 0.32 ? vec3(0.012, 0.018, 0.05) : vec3(0.92);
  float l2 = lat * 2.0;
  // (Read outside the branch, clamped to their black edges: a texture's
  // level of detail comes from its neighbours, which must read it too)
  float onBack = texture2D(uMark, vec2(l2 / 0.42 + 0.5, (t - 0.7) / 0.08)).r;
  float onChest = texture2D(uMark, vec2(0.5 - l2 / 0.36, (t - 0.76) / 0.0685)).r;
  if (back > 0.5) {
    c = mix(c, ink, onBack);
    float mark = riderBand(l2, -0.056, 0.056);
    c = mix(c, ECHO0, mark * riderBand(t, 0.794, 0.809));
    c = mix(c, ECHO1, mark * riderBand(t, 0.818, 0.833));
    c = mix(c, ECHO2, mark * riderBand(t, 0.842, 0.857));
    c = mix(c, ECHO3, mark * riderBand(t, 0.866, 0.881));
  } else c = mix(c, ink, onChest);
  return c;
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 relief = texture2D(uRelief, vMap).rgb;
  // Baked bent over: the waist's and the hips' creases open standing up
  float crease = (1.0 - uBent) * smoothstep(uHip.y - 0.22, uHip.y - 0.08, vStand.y) * (1.0 - smoothstep(uHip.y + 0.4, uHip.y + 0.56, vStand.y));
  float limb = vStand.z < 0.0 ? -1.0 : 1.0;
  vec3 p = vec3(vStand.xy, abs(vStand.z));
  // So do the armpits' folds, and the shade the legs cast on each other
  crease = max(crease, (1.0 - uBent) * (1.0 - smoothstep(0.08, 0.15, length(p - uShoulder + vec3(0.0, 0.09, 0.0)))));
  float legs = (1.0 - uBent) * (1.0 - smoothstep(uHip.y - 0.12, uHip.y + 0.02, vStand.y)) * step(p.z, 0.35);
  riderShade = mix(relief.b, 1.0, max(crease * 0.85, legs * 0.95));
  riderFlat = max(crease * 0.85, legs * (1.0 - smoothstep(0.05, 0.09, p.z)));
  // Along the arm from the shoulder, m
  vec3 upperDir = normalize(uElbow - uShoulder);
  vec3 foreDir = normalize(uWrist - uElbow);
  float along = dot(p - uShoulder, upperDir);
  if (along > uSleeve.x) along = uSleeve.x + max(0.0, dot(p - uElbow, foreDir));
  float skinTone = 0.0;
  vec3 c;
  // What this point wears: a garment as modelled, or one lengthened over
  // the skin (long sleeves, knickers, high socks)
  float jersey = step(0.5, vGarment) * step(vGarment, 1.5);
  float shorts = step(1.5, vGarment) * step(vGarment, 2.5);
  float sock = step(2.5, vGarment) * step(vGarment, 3.5);
  // Nothing of the foot under the shoe's collar, which rises to the instep:
  // it would come through the upper
  float ahead = p.x - uAnkle.x;
  if (sock > 0.5 && p.y < uAnkle.y - 0.0165 + 0.008 * smoothstep(-0.005, 0.02, ahead) + 0.3 * max(0.0, ahead)) discard;
  float glove = step(3.5, vGarment);
  float bare = step(vGarment, 0.5);
  // (The hands hang lower than the hips, far to the sides)
  float isArm = bare * max(step(0.8, p.y), step(0.35, p.z));
  float sleeved = isArm * (1.0 - riderStep(uSleeve.y, along));
  float isLeg = bare - isArm;
  float knicker = isLeg * riderStep(uShortsEnd, p.y);
  float under = isLeg * (1.0 - riderStep(uSockTop, p.y));
  float ankle = sock * riderStep(uSockTop, p.y);
  if (jersey + sleeved > 0.5) {
    float t = (p.y - uHip.y) / 0.5;
    vec2 round = vec2(vStand.x + 0.012, vStand.z);
    // (Never atan(0, 0): it has no value, and one such pixel is a flare)
    float side = atan(abs(round.y) + 1e-6, round.x) / 1.5707963;
    vec3 torso = riderJersey(t, side * limb, side, vStand.z);
    // The sleeves, set in along the baked seam round the armhole
    vec3 sleeve = uJersey0;
    if (uPattern > 4.5 && uPattern < 5.5) sleeve = mix(uJersey0, uJersey1, 0.85);
    if (uPattern > 6.5) sleeve = uJersey1;
    // The cuff: a band of the accent colour
    sleeve = mix(sleeve, uJersey2, riderBand(along, uSleeve.y - 0.03, uSleeve.y + 1.0));
    // (Past the seam, and round the arm: not the ribs under it)
    float round_ = length(p - uShoulder - upperDir * dot(p - uShoulder, upperDir));
    float in_ = max(riderStep(-0.005, along) * (1.0 - riderStep(mix(0.125, 0.07, smoothstep(0.04, 0.12, along)), round_)), sleeved);
    c = mix(torso, sleeve, in_);
    // The collar in the accent colour, up to its baked seam: as wide all
    // round, measured from the neck's opening (an oval in the tipped plane
    // it was cut along)
    float drop = max(0.0, -dot(p.xy - uCollar, vec2(0.371, 0.928)));
    float past = max(0.0, length(vec2((p.x - 0.026) / 0.049, p.z / 0.058)) - 1.0) * 0.0535;
    c = mix(c, uJersey2, (1.0 - in_) * (1.0 - riderStep(0.0255, length(vec2(drop, past)))));
    // The hem's gripper
    float hem = p.y - uHip.y - 0.02 + 0.14 * p.x;
    c = mix(c, uJersey2, (1.0 - in_) * riderBand(hem, 0.009, 0.013) * (1.0 - uBent * smoothstep(0.02, 0.05, p.x)));
  } else if (shorts + knicker > 0.5) {
    c = uShorts;
    // The wide band at the end of the leg, a line of the accent on it
    float end = p.y - uShortsEnd;
    c = mix(c, uShortsAccent, riderBand(end, 0.018, 0.03) + riderBand(end, 0.036, 0.0395));
  } else if (glove > 0.5) {
    c = uGlove;
    // The palm's leather, darker, stitched to the back's mesh; a ribbed
    // cuff, its closure tab across the back of the wrist
    float back = dot(p - uWrist, normalize(vec3(0.2, 0.9, 0.35)));
    float past = dot(p - uWrist, foreDir);
    float cuff = 1.0 - riderStep(0.004, past);
    c *= 0.72 + 0.28 * riderStep(0.0, back);
    c = mix(c, c + 0.035, riderBand(back, 0.0016, 0.0026) * step(0.5, fract(past * 260.0)) * (1.0 - cuff));
    c *= 1.0 - cuff * (0.18 + 0.12 * step(0.5, fract(past * 420.0)));
    c = mix(c, c * 1.5 + 0.03, riderBand(past, -0.012, 0.0) * riderStep(0.006, back));
  } else if (sock * (1.0 - ankle) + under > 0.5) {
    c = uSock;
    float down = uSockTop - p.y;
    c = mix(c, uSockAccent, riderBand(down, 0.012, 0.022) + riderBand(down, 0.028, 0.033));
  } else {
    skinTone = 1.0;
    vec3 photo = texture2D(uSkinMap, vMap).rgb * 2.0;
    // (The photo's knees, held pressed: too red bent and in the sun)
    photo = mix(vec3(dot(photo, vec3(0.3, 0.59, 0.11))), photo, 0.55);
    c = uSkin * mix(photo, vec3(0.95, 0.93, 0.91), ankle);
    // Redder over the knees and the elbows, where it is thin over bone
    float joints_ = exp(-pow(length(p - uElbow) / 0.06, 2.0));
    c *= mix(vec3(1.0), vec3(1.05, 0.88, 0.85), joints_ * 0.5);
  }
  // A sock worn lower than modelled: no trace of its edge on the skin
  // (nor of the shade it cast under itself)
  ankle = max(ankle, isLeg * (1.0 - knicker) * (1.0 - under) * (1.0 - smoothstep(uSockEnd, uSockEnd + 0.012, p.y)) * step(uSockTop, uSockEnd - 0.02));
  riderFlat = max(riderFlat, ankle);
  riderShade = mix(riderShade, 1.0, ankle);
  riderSkin = skinTone;
  // Cloth: a fine knit that catches the light, fading out where it would
  // be finer than a pixel
  vec2 weave = vMap * 1500.0;
  float fade = (1.0 - smoothstep(0.25, 0.9, length(fwidth(weave)))) * (1.0 - skinTone);
  riderKnit = vec2(sin(weave.x * 3.1416), sin(weave.y * 3.1416 + step(1.0, mod(weave.x, 2.0)) * 3.1416)) * fade;
  c *= 1.0 + 0.05 * riderKnit.x * riderKnit.y;
  // Some of the shade takes the sun's light too
  diffuseColor.rgb = c * mix(1.0, riderShade, 0.45);
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(shortsRough(vGarment), 0.52, riderSkin);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  vec2 xy = texture2D(uRelief, vMap).rg * 2.0 - 1.0;
  normal = riderBump(normal, xy * (1.0 - riderFlat) + riderKnit * 0.12);
}`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
// Fabric is no mirror: a third of the skin's reflectance; the sheen is
// the cloth's alone
material.specularColor *= mix(0.35, 1.0, riderSkin);
material.specularF90 = mix(0.4, 1.0, riderSkin);
#ifdef USE_SHEEN
material.sheenColor *= 1.0 - riderSkin;
#endif`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
// Skin's warmth: light that went in and came out reddened
totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.55, 0.45) * 0.05 * riderSkin;
${RIM.replace('0.2;', 'mix(0.2, 0.06, riderSkin);')}`,
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
reflectedLight.indirectDiffuse *= riderShade;
reflectedLight.indirectSpecular *= riderShade;
${FLESH('riderSkin')}`,
      )
      .replace(
        'void main() {',
        `// Lycra shorts smoother than the jersey's knit, socks the roughest
float shortsRough(float g) {
  return g < 1.5 ? 0.82 : g < 2.5 ? 0.62 : g < 3.5 ? 0.95 : 0.75;
}
void main() {`,
      );
  };
  material.customProgramCacheKey = () => `rider-body-${sex}`;
  return { material, onBar, bent };
}

/** The scalp each style paints: how dense, how far the hair lies over it */
const SCALP: Record<RiderSpec['hair']['style'], number> = {
  bald: 0,
  buzz: 0.95,
  short: 0.9,
  messy: 0.9,
  curly: 0.9,
  long: 0.9,
  ponytail: 0.95,
  bun: 0.95,
};

/** The head: its own skin's map, the scalp and the stubble painted on it */
export function headMaterial(spec: RiderSpec) {
  const modelled =
    hairModel(spec.hair.style, spec.helmet.style !== 'none') !== null;
  const material = new THREE.MeshPhysicalMaterial({
    // A broad soft highlight, warm at grazing angles
    roughness: 0.55,
    metalness: 0,
    sheen: 0.25,
    sheenColor: new THREE.Color(1, 0.76, 0.66),
    sheenRoughness: 0.55,
    specularColor: new THREE.Color(1, 0.9, 0.84),
  });
  const uniforms = {
    uSkin: { value: skinColour(spec.skin) },
    uHair: { value: hairColour(spec.hair.colour) },
    uScalp: {
      value:
        modelled || spec.hair.style === 'bald'
          ? SCALP[spec.hair.style]
          : SCALP.buzz,
    },
    // Modelled hair lies over the scalp: drawn in under it, m
    uTuck: { value: modelled ? 0.006 : 0 },
    // (Darker than the hair, never as black as ink)
    uBrow: { value: browColour(spec.hair.colour) },
    uLip: {
      value: { none: 0, stubble: 0.3, moustache: 1, beard: 1 }[spec.facialHair],
    },
    uBeard: { value: spec.facialHair === 'beard' ? 1 : 0 },
    uStubble: {
      value: { none: 0, stubble: 0.9, moustache: 0.15, beard: 0.9 }[
        spec.facialHair
      ],
    },
    uRelief: peopleMap(`head-${spec.face}-relief`, NEUTRAL),
    uSkinMap: peopleMap(`head-${spec.face}-skin`, HALF, true),
    // Its brows, and where a moustache grows on it
    uHairs: peopleMap(`head-${spec.face}-hairs`, [0, 0, 0, 255]),
    uGrowth: peopleMap('head-growth', [0, 0, 0, 255]),
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vMap;\nuniform sampler2D uGrowth;\nuniform float uTuck;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvMap = uv;\ntransformed -= objectNormal * uTuck * smoothstep(0.5, 0.95, textureLod(uGrowth, uv, 2.0).r);',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${COMMON}
${RELIEF}
uniform sampler2D uSkinMap, uGrowth, uHairs;
uniform vec3 uSkin, uHair, uBrow;
uniform float uScalp, uStubble, uTuck, uLip, uBeard;
const float BROW = 0.415;
float riderSkin = 1.0;
float riderShade = 1.0;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  riderShade = texture2D(uRelief, vMap).b;
  vec3 hairs = texture2D(uHairs, vMap).rgb;
  vec3 c = uSkin * texture2D(uSkinMap, vMap).rgb * 2.0;
  vec3 growth = texture2D(uGrowth, vMap).rgb;
  // Cropped, the hairline sits a finger lower than modelled hair's roots
  float brow = (1.0 - smoothstep(0.08, 0.16, abs(vMap.y - BROW))) * step(uTuck, 0.0);
  growth.r = max(growth.r, texture2D(uGrowth, vMap - vec2(0.035 * brow, 0.0)).r);
  float grain = growth.b;
  // Cropped hair, drawn hair by hair; under modelled hair, as light as it
  vec3 cropped = uHair * (uTuck > 0.0 ? 0.42 + 0.75 * grain : 0.24 + 0.55 * grain);
  float scalp = growth.r * uScalp * (0.86 + 0.24 * grain);
  if (uTuck > 0.0) scalp = min(1.0, scalp * 1.6);
  float jaw = growth.g * uStubble * (0.35 + 0.65 * grain);
  float hair = clamp(max(scalp, jaw), 0.0, 1.0);
  c = mix(c, cropped, hair);
  // Drawn hair by hair: the brows, the moustache, the beard
  float drawn = max(hairs.r, max(hairs.g * uLip, hairs.b * uBeard));
  c = mix(c, uBrow, drawn);
  riderSkin = 1.0 - max(hair, drawn);
  diffuseColor.rgb = c * mix(1.0, riderShade, 0.4);
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(0.9, roughnessFactor, riderSkin);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
normal = riderBump(normal, texture2D(uRelief, vMap).rg * 2.0 - 1.0);`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
material.specularColor *= mix(0.3, 1.0, riderSkin);
material.specularF90 *= mix(0.1, 0.7, riderSkin);
#ifdef USE_SHEEN
material.sheenColor *= riderSkin;
#endif`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.6, 0.5) * 0.05 * riderSkin;`,
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
reflectedLight.indirectDiffuse *= riderShade;
reflectedLight.indirectSpecular *= riderShade;
${FLESH('riderSkin')}`,
      );
  };
  material.customProgramCacheKey = () => 'rider-head';
  return material;
}

const ALONG = /* glsl */ `vec3 q0 = dFdx(-vViewPosition);
  vec3 q1 = dFdy(-vViewPosition);
  vec3 along = cross(q1, normal) * dFdx(vMap).y + cross(normal, q0) * dFdy(vMap).y;
  along /= max(length(along), 1e-12);`;
/**
 * Hair: strands cut out of sheets, tinted, their shine running along them
 * (Kajiya and Kay's two highlights, a pale one and one of the hair's own
 * colour). `atlas` holds the strands' tone, `blank` until it is there
 */
function strands(
  hex: number,
  atlas: { value: THREE.Texture },
  /** How the atlas is read into the colour's share and its cover */
  read: string,
  key: string,
  /** How much of the light the pale highlight gives back */
  shine: number,
  /** How much fuller each halving of the map makes it */
  thick: number,
  /** How much a lock seen from afar fades to its sides */
  fade: number,
) {
  const material = new THREE.MeshPhysicalMaterial({
    roughness: 0.8,
    metalness: 0,
    specularIntensity: 0,
    side: THREE.DoubleSide,
    // Hairs are finer than a pixel: each covers a share of its samples,
    // where a hard cut would turn a lock into a flake
    alphaToCoverage: true,
  });
  const uniforms = { uHair: { value: hairColour(hex) }, uAtlas: atlas };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vMap;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvMap = uv;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${COMMON}
uniform vec3 uHair;
uniform sampler2D uAtlas;
varying vec2 vMap;`,
      )
      .replace(
        '#include <map_fragment>',
        `{
  vec4 strand = texture2D(uAtlas, vMap);
  float tone, cover;
  ${read}
  // Farther off, the mipmaps average the strands' cover away: kept up
  // (and four samples make five steps: a grain between them)
  vec2 texel = vMap * vec2(textureSize(uAtlas, 0));
  float mip = max(0.0, 0.5 * log2(max(dot(dFdx(texel), dFdx(texel)), dot(dFdy(texel), dFdy(texel)))));
  // A lock too small for its hairs to be told apart is a smudge, not a
  // tile: it fades to its sides, its root and its tip
  float side = abs(fract(vMap.x * 8.0) - 0.5) * 2.0;
  float blur = smoothstep(1.5, 4.0, mip);
  cover *= 1.0 - FADE * blur * max(smoothstep(0.35, 0.95, side), max(smoothstep(0.82, 1.0, vMap.y), smoothstep(0.35, 0.0, vMap.y)));
  float grain = riderHash(floor(gl_FragCoord.xy) + floor(vMap * 64.0) * 7.0);
  cover = clamp(cover * (1.0 + mip * THICK) + (grain - 0.5) * 0.14, 0.0, 1.0);
  if (cover < 0.13) discard;
  diffuseColor = vec4(uHair * tone, cover);
}`
          .replace('THICK', thick.toFixed(2))
          .replace('FADE', fade.toFixed(1)),
      )
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
// A sheet is lit as the hair it stands for, whichever side is seen
normal *= faceDirection;`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
{
  // The strands run down the sheets: along the map's height
  HANGS
  if (dot(along, along) > 0.0) {
    // (Fading where the hair faces along its own way: it has none there)
    float runs = smoothstep(0.0, 0.5, length(along));
    vec3 T = normalize(along);
    float jitter = (diffuseColor.g / max(uHair.g, 1e-3) - 0.8) * 0.25;
    for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
      vec3 L = directionalLights[i].direction;
      vec3 H = normalize(L + geometryViewDir);
      float lit = runs * smoothstep(-0.1, 0.35, dot(normal, L));
      float a = dot(normalize(T + normal * (0.08 + jitter)), H);
      float b = dot(normalize(T - normal * (0.12 - jitter)), H);
      float white = pow(max(0.0, 1.0 - a * a), 40.0);
      float tinted = pow(max(0.0, 1.0 - b * b), 12.0);
      // (The sky's own light shines too, but not as blue as it is)
      vec3 light = mix(vec3(dot(directionalLights[i].color, vec3(0.333))), directionalLights[i].color, 0.35);
      reflectedLight.directSpecular += light * lit * (SHINE * white + diffuseColor.rgb * 0.35 * tinted);
    }
  }
}
#endif`
          .replace('SHINE', shine.toFixed(3))
          .replace('HANGS', ALONG),
      );
  };
  material.customProgramCacheKey = () => `rider-strands-${key}`;
  return material;
}

/** The hair: locks cut from one sheet of straight strands, or of curls */
export const hairMaterial = (hex: number, model: HairModel) => {
  const curls = model === 'curly';
  // Short, over skin already painted dark: softer
  const fur = model === 'beard' || model === 'moustache';
  const cut = model === 'short' || model === 'messy';
  return strands(
    hex,
    peopleMap(curls ? 'hair-curls' : 'hair-strands', [120, 120, 120, 255]),
    'tone = strand.g * 2.0; cover = strand.a;',
    curls ? 'curls' : fur ? 'fur' : cut ? 'cut' : 'straight',
    // Curls, bristles and cut hair send it everywhere: a lock of it shining
    // whole is a pale tile
    curls || fur || cut ? 0.006 : 0.03,
    0.2,
    curls ? 0.3 : 0.7,
  );
};

/** Lashes: cut from the same strands as the hair */
export const fringeMaterial = (hex: number) =>
  strands(
    // (Dark on the fairest too)
    new THREE.Color(hex).lerp(new THREE.Color(0x24140a), 0.8).getHex(),
    peopleMap('hair-strands', [120, 120, 120, 0]),
    'tone = 0.5 + strand.g; cover = strand.a;',
    'fringe',
    0,
    0.2,
    0,
  );
