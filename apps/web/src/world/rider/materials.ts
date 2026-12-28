import * as THREE from 'three';

import type { RiderSpec } from './spec';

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

export const colour = (hex: number) =>
  new THREE.Color().setHex(hex, THREE.SRGBColorSpace);

let mark: THREE.Texture | null = null;
/**
 * The name on the jersey, white on black, drawn once in World's own
 * letters and shared by every rider. Blank where there is no page to draw
 * it on (a test)
 */
export function wordmark(): THREE.Texture {
  if (mark) return mark;
  if (typeof document === 'undefined')
    return (mark = new THREE.DataTexture(new Uint8Array(4), 1, 1));
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  // (Room under the p: its edge is drawn on all the way down the back)
  canvas.height = 88;
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  const draw = () => {
    const pen = canvas.getContext('2d');
    if (!pen) return;
    pen.fillStyle = '#000';
    pen.fillRect(0, 0, 512, 88);
    pen.fillStyle = '#fff';
    pen.font = '700 60px Fredoka, system-ui, sans-serif';
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.fillText('OpenAthlete', 256, 46, 500);
    texture.needsUpdate = true;
  };
  draw();
  // Again in the right letters, should they still be on their way
  void document.fonts?.load('700 60px Fredoka').then(draw, () => undefined);
  return (mark = texture);
}

/** Shared helpers for the rider's shaders */
export const COMMON = /* glsl */ `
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
export const RIM = /* glsl */ `{
  float rim = 1.0 - clamp(dot(normal, normalize(vViewPosition + 1e-6)), 0.0, 1.0);
  totalEmissiveRadiance += mix(diffuseColor.rgb, vec3(0.75, 0.86, 1.0), 0.35) * rim * rim * rim * 0.2;
}`;

/**
 * Skin is not a painted surface: light goes in, wanders and comes out
 * redder. Where the sun falls away it dies through orange and red, not
 * grey, and in the shade the blood still shows
 */
export const FLESH = (amount: string) => /* glsl */ `{
  float lit = dot(reflectedLight.directDiffuse, vec3(0.333)) / max(dot(diffuseColor.rgb, vec3(0.333)), 1e-3);
  vec3 through = mix(vec3(1.35, 0.8, 0.62), vec3(1.0), smoothstep(0.0, 0.42, lit));
  reflectedLight.directDiffuse *= mix(vec3(1.0), through, ${amount});
  // (A dark skin in the shade, its forms kept: the screen would show it black)
  float open_ = 1.0 + 1.6 * (1.0 - smoothstep(0.0, 0.42, lit)) * (1.0 - smoothstep(0.04, 0.2, dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))));
  reflectedLight.indirectDiffuse *= mix(vec3(1.0), vec3(1.1, 0.95, 0.88) * open_, ${amount});
}`;

/** A skin's colour, a little deeper than the swatch: the sun washes it out */
export const skinColour = (hex: number) => {
  const c = colour(hex);
  const l = 0.3 * c.r + 0.59 * c.g + 0.11 * c.b;
  const deepen = (x: number) => Math.max(0, l + (x - l) * 1.3) * 0.95;
  return c.setRGB(deepen(c.r), deepen(c.g), deepen(c.b));
};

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
  // A bare hand is skin all over, a gloved one at the fingers
  const bare = key === 'hand' && colours[0] === colours[1];
  const material = new THREE.MeshPhysicalMaterial(options);
  const uniforms = {
    uColours: {
      value: colours.map((c, i) =>
        key === 'hand' && (i === 1 || bare) ? skinColour(c) : colour(c),
      ),
    },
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
  // The tint is the mirror's colour, its hue turning from the foot of the
  // lens to its top as a multilayer mirror's does; the vertex colour is how
  // far up it is
  const tint = colour(hex);
  const { h, s, l } = tint.getHSL({ h: 0, s: 0, l: 0 });
  const vivid = (turn: number, light: number) =>
    new THREE.Color().setHSL((h + turn + 1) % 1, Math.min(1, s * 1.25), light);
  const material = new THREE.MeshPhysicalMaterial({
    metalness: 0.6,
    roughness: 0.07,
    clearcoat: 0.12,
    clearcoatRoughness: 0.03,
    vertexColors: true,
    envMapIntensity: 0.9,
  });
  const uniforms = {
    uFoot: { value: vivid(0.035, Math.min(0.55, l * 1.15)) },
    uTop: { value: vivid(-0.045, l * 0.75) },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec3 uFoot, uTop;',
      )
      .replace(
        '#include <color_fragment>',
        'diffuseColor.rgb = mix(uFoot, uTop, smoothstep(0.1, 0.95, vColor.r));',
      )
      // It glows a little: in a dim studio a mirror would only show the walls
      .replace(
        '#include <emissivemap_fragment>',
        `// What a mirror lens shows: a sky, and the land's dark ridge under it,
// each with a crisp edge between
vec3 seen = inverseTransformDirection(
  reflect(-normalize(vViewPosition), normal), viewMatrix);
float bearing = atan(seen.z, seen.x);
float ridge = 0.03 * sin(bearing * 5.0) + 0.018 * sin(bearing * 13.0 + 1.0);
float land = 1.0 - smoothstep(-0.012, 0.012, seen.y - ridge);
totalEmissiveRadiance = diffuseColor.rgb * mix(0.62, 0.16, land);
diffuseColor.rgb *= mix(1.0, 0.45, land);`,
      );
  };
  return material;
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
    uWordmark: { value: wordmark() },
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
uniform float uSoleTop, uS;
uniform sampler2D uWordmark;`,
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
  float toes = riderBand(p.x, 0.142, 0.198) * smoothstep(0.55, 0.75, vLocalNormal.y);
  vec2 sideCell = fract(vec2(p.x * 260.0, p.y * 260.0 + step(0.5, fract(p.x * 130.0)) * 0.5)) - 0.5;
  float sideHole = 1.0 - smoothstep(0.18, 0.3, length(sideCell));
  float vent = riderBand(p.x, 0.078 - 0.4 * h, 0.128 - 0.6 * h) * riderBand(h, 0.011, 0.034) * riderStep(0.02, abs(p.z));
  c *= 1.0 - 0.34 * max(hole * toes, sideHole * vent);
  // The closure flap from the outer side, its edge across the instep,
  // stitched, and its faint shadow on the tongue under it
  float edge = -0.011 + 0.07 * (p.x - 0.05);
  float instep = riderBand(p.x, 0.012, 0.15) * riderStep(0.02, h);
  float flapLine = riderBand(pz, edge - 0.0007, edge + 0.0007) * instep;
  float flapShade = riderBand(pz, edge - 0.005, edge) * instep * smoothstep(edge - 0.005, edge, pz);
  float flapStitch = riderBand(pz, edge + 0.0025, edge + 0.0033) * instep * step(0.5, fract(p.x * 420.0));
  // The tongue showing between the flap and the wires' guides: dark mesh
  float throat = riderBand(pz, edge - 0.004 - 0.12 * (0.142 - p.x), edge) * riderBand(p.x, 0.03, 0.142) * riderStep(0.02, h);
  c = mix(c, vec3(0.05, 0.053, 0.06) * (0.8 + 0.5 * hole), throat);
  c *= 1.0 - 0.45 * flapLine - 0.14 * flapShade - 0.2 * flapStitch;
  // A welded guard round the foot of the upper, higher over the toes
  float guard = 1.0 - riderStep(0.0095 + 0.006 * smoothstep(0.17, 0.215, p.x), h);
  c *= 1.0 - 0.13 * guard;
  // The heel counter, its edge rising towards the back, in the accent
  float counterEdge = -0.024 - 0.32 * h;
  float counter = (1.0 - riderStep(counterEdge, p.x)) * (1.0 - riderStep(0.072, h));
  c = mix(c, uAccent, counter);
  // The wordmark along the outer side, read from outside on either shoe
  vec2 mark = vec2((p.x + 0.022) / 0.076, (h - 0.0145 - 0.1 * (p.x + 0.022)) / 0.0131);
  if (vSide < 0.0) mark.x = 1.0 - mark.x;
  float inMark = step(0.0, mark.x) * step(mark.x, 1.0) * step(0.0, mark.y) * step(mark.y, 1.0) * step(0.004, pz);
  c = mix(c, uAccent, texture2D(uWordmark, mark).r * inMark);
  float seams = riderBand(p.x, counterEdge + 0.0025, counterEdge + 0.0032);
  c *= 1.0 - 0.22 * seams * step(0.5, fract((p.y + p.x) * 420.0)) * (1.0 - riderStep(0.07, h));
  // A reflective tab up the back of the heel
  float tab = riderBand(p.z, -0.0065, 0.0065) * riderBand(h, 0.034, 0.068) * (1.0 - riderStep(-0.03, p.x));
  c = mix(c, vec3(0.78, 0.8, 0.82), tab);
  // Inside the collar: dark padded mesh, where the surface faces in
  vec2 q = vec2((p.x + 0.014) / 0.042, p.z / 0.029);
  // In the geometry's own frame: the right shoe's normals turned with it
  vec2 nh = vLocalNormal.xz;
  float inward = -dot(nh, normalize(q + 1e-5)) / max(length(nh), 1e-4);
  float lining = smoothstep(0.1, 0.35, inward) * (1.0 - smoothstep(1.2, 1.45, length(q))) * smoothstep(0.035, 0.05, h);
  // and its padded rim, rolled over the top
  lining = max(lining, smoothstep(0.45, 0.7, vLocalNormal.y) * (1.0 - smoothstep(1.3, 1.45, length(q))) * smoothstep(0.045, 0.055, h));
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
