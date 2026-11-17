import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import { rng } from '../../scene/random';
import { islandUniforms } from './shared';

/**
 * World's own low-poly nature kit, generated: round broadleaf crowns, tiered
 * pines, cypresses, bushes, rocks. Faceted, coloured per vertex (light on
 * top, shade underneath, darker deep inside), no texture at all: one
 * material for the whole island, a few hundred triangles a tree, and a
 * family that is coherent because it is one generator.
 */

export interface ModelPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

/** A model at three levels of detail: near (shadows), mid, far */
export interface NatureModel {
  name: string;
  near: ModelPart[];
  mid: ModelPart[];
  far: ModelPart[];
}

export type NatureSet = Map<string, NatureModel>;

const srgb = (hex: number) =>
  new THREE.Color().setHex(hex, THREE.SRGBColorSpace);

const PALETTE = {
  trunk: srgb(0x6b4a33),
  leafLight: [srgb(0x9fd14f), srgb(0x8cc640), srgb(0xb3d65a)],
  leafDark: [srgb(0x3f7a2a), srgb(0x356f2c), srgb(0x4d7f22)],
  pineLight: srgb(0x5f9a45),
  pineDark: srgb(0x1f4f33),
  cypressLight: srgb(0x4f8a3e),
  cypressDark: srgb(0x1d4428),
  rockLight: srgb(0xb9b2a6),
  rockDark: srgb(0x6f6a66),
};

/** Paints a geometry from its height: shade at the bottom, light at the top */
function paint(
  geometry: THREE.BufferGeometry,
  dark: THREE.Color,
  light: THREE.Color,
  random: () => number,
) {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const centre = box.getCenter(new THREE.Vector3());
  const radius = box.getSize(new THREE.Vector3()).length() / 2;
  const positions = geometry.getAttribute('position');
  const colours = new Float32Array(positions.count * 3);
  const colour = new THREE.Color();
  const v = new THREE.Vector3();
  for (let i = 0; i < positions.count; i += 3) {
    // Per face: the low-poly look comes from flat colours
    v.set(0, 0, 0);
    for (let k = 0; k < 3; k += 1)
      v.add(new THREE.Vector3().fromBufferAttribute(positions, i + k));
    v.divideScalar(3);
    const up = (v.y - box.min.y) / Math.max(1e-3, box.max.y - box.min.y);
    const outward = v.clone().sub(centre).length() / radius;
    const t = Math.min(
      1,
      Math.max(0, up * 0.7 + outward * 0.35 + (random() - 0.5) * 0.18),
    );
    colour.copy(dark).lerp(light, t);
    for (let k = 0; k < 3; k += 1)
      colours.set([colour.r, colour.g, colour.b], (i + k) * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return geometry;
}

/** A sphere, its vertices pushed in and out: a lump of foliage or stone */
function lump(
  radius: number,
  detail: number,
  wobble: number,
  random: () => number,
) {
  const geometry = new THREE.IcosahedronGeometry(radius, detail).toNonIndexed();
  const positions = geometry.getAttribute('position');
  // The same vertex in several faces must move together: key by position
  const offsets = new Map<string, number>();
  const v = new THREE.Vector3();
  for (let i = 0; i < positions.count; i += 1) {
    v.fromBufferAttribute(positions, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    let offset = offsets.get(key);
    if (offset === undefined) {
      offset = 1 + (random() - 0.5) * wobble;
      offsets.set(key, offset);
    }
    v.multiplyScalar(offset);
    positions.setXYZ(i, v.x, v.y, v.z);
  }
  return geometry;
}

function trunk(height: number, radius: number, random: () => number) {
  const geometry = new THREE.CylinderGeometry(
    radius * 0.65,
    radius,
    height,
    5,
    1,
  ).toNonIndexed();
  geometry.translate(0, height / 2, 0);
  return paint(
    geometry,
    PALETTE.trunk.clone().multiplyScalar(0.7),
    PALETTE.trunk,
    random,
  );
}

function broadleaf(seed: number, detail: number): THREE.BufferGeometry {
  const random = rng(seed);
  const height = 5 + random() * 3;
  const crown = 2.4 + random() * 1.2;
  const variant = Math.floor(random() * PALETTE.leafLight.length);
  const parts = [trunk(height * 0.55, 0.28, random)];
  const blobs = 3 + Math.floor(random() * 3);
  for (let b = 0; b < blobs; b += 1) {
    const angle = random() * Math.PI * 2;
    const spread = b === 0 ? 0 : crown * (0.45 + random() * 0.3);
    const size = crown * (b === 0 ? 1 : 0.6 + random() * 0.3);
    const blob = lump(size, detail, 0.28, random);
    blob.translate(
      Math.cos(angle) * spread,
      height * 0.62 + (random() - 0.3) * crown * 0.5,
      Math.sin(angle) * spread,
    );
    parts.push(blob);
  }
  const crownGeometry = paint(
    mergeGeometries(parts.slice(1))!,
    PALETTE.leafDark[variant],
    PALETTE.leafLight[variant],
    random,
  );
  return mergeGeometries([parts[0], crownGeometry])!;
}

function pine(seed: number, detail: number): THREE.BufferGeometry {
  const random = rng(seed);
  const height = 7 + random() * 5;
  const tiers = 3 + Math.floor(random() * 2);
  const parts: THREE.BufferGeometry[] = [];
  for (let t = 0; t < tiers; t += 1) {
    const f = t / tiers;
    const radius = (2.2 + random() * 0.5) * (1 - f * 0.7);
    const tierHeight = (height * 0.55) / tiers + 1.2;
    const cone = new THREE.ConeGeometry(
      radius,
      tierHeight,
      detail ? 7 : 5,
      1,
    ).toNonIndexed();
    cone.rotateY(random() * Math.PI);
    cone.translate(0, height * 0.28 + f * height * 0.62 + tierHeight / 2, 0);
    parts.push(cone);
  }
  const crown = paint(
    mergeGeometries(parts)!,
    PALETTE.pineDark,
    PALETTE.pineLight,
    random,
  );
  return mergeGeometries([trunk(height * 0.35, 0.25, random), crown])!;
}

function cypress(seed: number, detail: number): THREE.BufferGeometry {
  const random = rng(seed);
  const height = 8 + random() * 4;
  const body = lump(1, detail, 0.18, random);
  body.scale(1.1, height * 0.45, 1.1);
  body.translate(0, height * 0.5, 0);
  const crown = paint(body, PALETTE.cypressDark, PALETTE.cypressLight, random);
  return mergeGeometries([trunk(1.2, 0.2, random), crown])!;
}

function bush(seed: number, detail: number): THREE.BufferGeometry {
  const random = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  for (let b = 0; b < 3; b += 1) {
    const blob = lump(0.7 + random() * 0.5, detail, 0.3, random);
    blob.scale(1, 0.75, 1);
    blob.translate((random() - 0.5) * 1.4, 0.5, (random() - 0.5) * 1.4);
    parts.push(blob);
  }
  const variant = Math.floor(random() * PALETTE.leafLight.length);
  return paint(
    mergeGeometries(parts)!,
    PALETTE.leafDark[variant],
    PALETTE.leafLight[variant],
    random,
  );
}

function rock(seed: number): THREE.BufferGeometry {
  const random = rng(seed);
  const stone = lump(1, 0, 0.45, random);
  stone.scale(1 + random() * 0.6, 0.55 + random() * 0.3, 1 + random() * 0.4);
  stone.rotateY(random() * Math.PI);
  stone.translate(0, 0.25, 0);
  return paint(stone, PALETTE.rockDark, PALETTE.rockLight, random);
}

/** A tuft of grass: a few thin blades, darker at the foot */
function tuft(seed: number): THREE.BufferGeometry {
  const random = rng(seed);
  const blades: THREE.BufferGeometry[] = [];
  const count = 5 + Math.floor(random() * 4);
  for (let b = 0; b < count; b += 1) {
    const h = 0.35 + random() * 0.45;
    const blade = new THREE.ConeGeometry(0.035, h, 3, 1).toNonIndexed();
    blade.translate(0, h / 2, 0);
    blade.rotateZ((random() - 0.5) * 0.7);
    blade.rotateY(random() * Math.PI * 2);
    blade.translate((random() - 0.5) * 0.35, 0, (random() - 0.5) * 0.35);
    blades.push(blade);
  }
  const variant = Math.floor(random() * PALETTE.leafLight.length);
  return paint(
    mergeGeometries(blades)!,
    PALETTE.leafDark[variant],
    PALETTE.leafLight[variant],
    random,
  );
}

const PETALS = [srgb(0xd9342b), srgb(0xf5f1e4), srgb(0xf2c230), srgb(0x8f6fd0)];

/** Wild flowers: a tuft with a few coloured heads (poppy, daisy, broom, lavender) */
function flowers(seed: number, petal: THREE.Color): THREE.BufferGeometry {
  const random = rng(seed);
  const parts = [tuft(seed + 1)];
  for (let f = 0; f < 3; f += 1) {
    const h = 0.45 + random() * 0.3;
    const x = (random() - 0.5) * 0.4;
    const z = (random() - 0.5) * 0.4;
    const stem = new THREE.CylinderGeometry(0.012, 0.012, h, 3).toNonIndexed();
    stem.translate(x, h / 2, z);
    parts.push(paint(stem, PALETTE.leafDark[0], PALETTE.leafDark[0], random));
    const head = new THREE.IcosahedronGeometry(0.07, 0).toNonIndexed();
    head.scale(1, 0.6, 1);
    head.translate(x, h, z);
    parts.push(paint(head, petal.clone().multiplyScalar(0.8), petal, random));
  }
  return mergeGeometries(parts)!;
}

/**
 * A tree seen from a kilometre: one lump of the right size and colour, the
 * trunk gone. A score of triangles where the near model has hundreds.
 */
function farCrown(
  seed: number,
  kind: 'broadleaf' | 'pine' | 'cypress',
): THREE.BufferGeometry {
  const random = rng(seed);
  const near =
    kind === 'broadleaf'
      ? broadleaf(seed, 0)
      : kind === 'pine'
        ? pine(seed, 0)
        : cypress(seed, 0);
  near.computeBoundingBox();
  const box = near.boundingBox!;
  const size = box.getSize(new THREE.Vector3());
  const crown =
    kind === 'pine'
      ? new THREE.ConeGeometry(0.5, 1, 5, 1).toNonIndexed()
      : new THREE.IcosahedronGeometry(0.5, 0).toNonIndexed();
  const bottom =
    kind === 'broadleaf'
      ? box.min.y + size.y * 0.35
      : box.min.y + size.y * 0.15;
  crown.scale(size.x * 0.9, box.max.y - bottom, size.z * 0.9);
  crown.translate(0, (box.max.y + bottom) / 2, 0);
  const palette =
    kind === 'pine'
      ? [PALETTE.pineDark, PALETTE.pineLight]
      : kind === 'cypress'
        ? [PALETTE.cypressDark, PALETTE.cypressLight]
        : [PALETTE.leafDark[seed % 3], PALETTE.leafLight[seed % 3]];
  return paint(crown, palette[0], palette[1], random);
}

/** Sway with the wind, more the higher up the plant: crowns move, feet don't */
function kitMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.9,
    metalness: 0,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = islandUniforms.uTime;
    shader.uniforms.uWind = islandUniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uTime;\nuniform float uWind;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  #ifdef USE_INSTANCING
  vec2 anchor = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
  #else
  vec2 anchor = vec2(0.0);
  #endif
  float gust = sin(uTime * 1.2 + anchor.x * 0.02 + anchor.y * 0.015) * 0.6 + sin(uTime * 2.6 + anchor.x * 0.06) * 0.2;
  float bend = max(transformed.y - 1.5, 0.0) * 0.012 * uWind;
  transformed.x += gust * bend;
  transformed.z += gust * bend * 0.5;
}`,
      );
    // A little light through the crowns and under them: never black
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.12;',
    );
  };
  return material;
}

const VARIANTS = 4;

/** The kit, as the nature set the scatter layers draw */
export function buildKit(): NatureSet {
  const material = kitMaterial();
  const set: NatureSet = new Map();
  const add = (
    name: string,
    make: (detail: number) => THREE.BufferGeometry,
    makeFar: () => THREE.BufferGeometry = () => make(0),
  ) => {
    const near: ModelPart[] = [{ geometry: make(1), material }];
    const far: ModelPart[] = [{ geometry: makeFar(), material }];
    const model: NatureModel = { name, near, mid: near, far };
    set.set(name, model);
  };
  for (let v = 0; v < VARIANTS; v += 1) {
    add(
      `Broadleaf_${v}`,
      (detail) => broadleaf(100 + v, detail),
      () => farCrown(100 + v, 'broadleaf'),
    );
    add(
      `Pine_${v}`,
      (detail) => pine(200 + v, detail),
      () => farCrown(200 + v, 'pine'),
    );
    add(
      `Cypress_${v}`,
      (detail) => cypress(300 + v, detail),
      () => farCrown(300 + v, 'cypress'),
    );
    add(`Bush_${v}`, (detail) => bush(400 + v, detail));
    add(`Rock_${v}`, () => rock(500 + v));
    add(`Tuft_${v}`, () => tuft(600 + v));
    add(`Flowers_${v}`, () => flowers(700 + v, PETALS[v % PETALS.length]));
  }
  return set;
}

export const KIT = {
  broadleaf: Array.from({ length: VARIANTS }, (_, v) => `Broadleaf_${v}`),
  pine: Array.from({ length: VARIANTS }, (_, v) => `Pine_${v}`),
  cypress: Array.from({ length: VARIANTS }, (_, v) => `Cypress_${v}`),
  bush: Array.from({ length: VARIANTS }, (_, v) => `Bush_${v}`),
  rock: Array.from({ length: VARIANTS }, (_, v) => `Rock_${v}`),
  tuft: Array.from({ length: VARIANTS }, (_, v) => `Tuft_${v}`),
  flowers: Array.from({ length: VARIANTS }, (_, v) => `Flowers_${v}`),
};
