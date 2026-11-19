import * as THREE from 'three';

import { type Standing } from '../../rider/anatomy';
import {
  BEARDS,
  FACES,
  HAIRS,
  HAIR_COLOURS,
  JERSEY_COLOURS,
  SKINS,
  riderSpecOf,
} from '../../rider/look';
import { buildRider } from '../../rider/rider';
import { rng } from '../../scene/random';
import type { ModelPart, NatureSet } from './kit';

/**
 * The people by the road (the fans on the cols, the villagers) drawn as the
 * riders are: the same sculpted bodies, faces, hair and shading, on foot.
 * Each figure is a rider built once, stood up (see anatomy's standing),
 * then frozen: its skinned meshes baked to still ones, so hundreds are
 * drawn instanced, a draw per material and figure.
 *
 * The riders' materials paint the kit and the face from the rest pose's
 * coordinates: a baked figure keeps them as its `position`, and carries
 * where each point stands now as `posed`, which the shader draws.
 */

/** Figures: looks crossed with the ways of standing */
const STANDS: Standing[] = ['cheer', 'clap', 'watch', 'wave', 'cheer', 'watch'];
const FIGURES = 12;

export const FAN_MODELS = Array.from({ length: FIGURES }, (_, i) => `Fan_${i}`);

/** Draws a material's points where the figure stands, not at rest */
function posed<M extends THREE.Material>(material: M): M {
  const base = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    base.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec3 posed;\nattribute vec3 posedNormal;',
      )
      .replace(
        '#include <defaultnormal_vertex>',
        'objectNormal = posedNormal;\n#include <defaultnormal_vertex>',
      )
      .replace(
        '#include <project_vertex>',
        'transformed = posed;\n#include <project_vertex>',
      );
  };
  material.customProgramCacheKey = () => `${key}|posed`;
  return material;
}

/** The shadow of a posed figure */
function posedDepth(): THREE.MeshDepthMaterial {
  const depth = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
  });
  depth.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 posed;')
      .replace(
        '#include <project_vertex>',
        'transformed = posed;\n#include <project_vertex>',
      );
  };
  depth.customProgramCacheKey = () => 'fan-depth';
  return depth;
}

/** A figure's look: casual colours on the riders' sculpture */
function lookFor(index: number) {
  const random = rng(5100 + index * 31);
  const one = <T>(values: readonly T[]) =>
    values[Math.floor(random() * values.length)];
  const hair = one(HAIRS.filter((h) => h !== 'bald' || random() < 0.4));
  const spec = riderSpecOf({
    skin: SKINS[(index * 5) % SKINS.length],
    face: FACES[index % FACES.length],
    hair,
    hairColour: one(HAIR_COLOURS),
    beard: one(BEARDS),
    jersey: JERSEY_COLOURS[(index * 3) % JERSEY_COLOURS.length],
    design: random() < 0.6 ? 'plain' : 'band',
    helmet: 0xf4f4f0,
    bike: 0x13205f,
  });
  // On foot: no helmet, sunglasses now and then, everyday shorts
  return {
    ...spec,
    helmet: { ...spec.helmet, style: 'none' as const },
    glasses:
      random() < 0.3
        ? { ...spec.glasses, style: 'wrap' as const, lens: 0x1c1d22 }
        : { ...spec.glasses, style: 'none' as const },
    shorts: {
      ...spec.shorts,
      style: 'shorts' as const,
      colour: [0x2f4a6e, 0x3d3d3d, 0x6b5b45, 0xc9b994][index % 4],
    },
    socks: { ...spec.socks, length: 'low' as const },
  };
}

/** One figure, baked: its parts, a geometry and a material each */
function bakeFigure(index: number): ModelPart[] {
  const spec = lookFor(index);
  const rider = buildRider(spec as Parameters<typeof buildRider>[0], 'game');
  rider.stand(STANDS[index % STANDS.length]);
  rider.object.updateMatrixWorld(true);
  const depth = posedDepth();
  const parts: ModelPart[] = [];
  const point = new THREE.Vector3();
  // Turned to face +z, as the island's figures do (they face the road)
  const turn = new THREE.Matrix4().makeRotationY(-Math.PI / 2);
  rider.object.traverse((child) => {
    if (!(child instanceof THREE.Mesh) || !child.visible) return;
    const source = child.geometry as THREE.BufferGeometry;
    const count = source.getAttribute('position').count;
    const placed = new Float32Array(count * 3);
    const world = turn.clone().multiply(child.matrixWorld);
    for (let v = 0; v < count; v += 1) {
      child.getVertexPosition(v, point);
      point.applyMatrix4(world);
      placed.set([point.x, point.y, point.z], v * 3);
    }
    // Normals where it stands: worked out from the posed points
    const shape = new THREE.BufferGeometry();
    shape.setAttribute('position', new THREE.BufferAttribute(placed, 3));
    if (source.index) shape.setIndex(source.index);
    shape.computeVertexNormals();
    const geometry = source.clone();
    geometry.deleteAttribute('skinIndex');
    geometry.deleteAttribute('skinWeight');
    geometry.setAttribute('posed', new THREE.BufferAttribute(placed, 3));
    geometry.setAttribute('posedNormal', shape.getAttribute('normal'));
    // Bounds where it stands, for the shadows' and the culling's sake
    geometry.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(0, 0.9, 0),
      1.2,
    );
    geometry.boundingBox = new THREE.Box3(
      new THREE.Vector3(-0.8, 0, -0.8),
      new THREE.Vector3(0.8, 2.2, 0.8),
    );
    const materials = Array.isArray(child.material)
      ? child.material
      : [child.material];
    for (const m of materials) {
      const material = posed(m as THREE.Material);
      material.userData.depth = depth;
      parts.push({ geometry, material });
    }
  });
  return parts;
}

/**
 * The figures, near only: the island's old, simpler fans take over in the
 * distance, where a face is a few pixels (see island-renderer)
 */
export function fanSet(): NatureSet {
  const set: NatureSet = new Map();
  for (let i = 0; i < FIGURES; i += 1) {
    const parts = bakeFigure(i);
    set.set(FAN_MODELS[i], {
      name: FAN_MODELS[i],
      near: parts,
      mid: parts,
      far: [],
    });
  }
  return set;
}
