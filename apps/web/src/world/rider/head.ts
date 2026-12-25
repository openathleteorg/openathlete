import * as THREE from 'three';

import { meshField } from './mesher';
import type { Sculpture, Vec3 } from './sdf';

/**
 * The head the helmets and the glasses are cut for, which the riders'
 * modelled ones are matched to (see rider.ts). In its bone's frame: x
 * forward (the face), y up, z the left ear; the origin is the top of the
 * neck. All sizes are for a 0.265 m head (chin to crown), scaled by `k`.
 */

/** The eyes' size, per face */
const EYE = [1, 0.9, 1.1, 0.96, 0.92, 1.06];

/** Where the eyes are, and how big, for a face */
export function eyes(face: number, k: number) {
  return {
    radius: 0.0158 * k * (0.94 + 0.06 * EYE[face]),
    centres: [1, -1].map(
      (side) => new THREE.Vector3(0.0835 * k, 0.088 * k, side * 0.035 * k),
    ) as [THREE.Vector3, THREE.Vector3],
  };
}

/** The cranium: helmets are shaped round it */
export const cranium = (k: number): { c: Vec3; r: Vec3 } => ({
  c: [-0.004 * k, 0.11 * k, 0],
  r: [0.106 * k, 0.099 * k, 0.083 * k],
});

/** A sculpture's mesh, each vertex tagged with its region */
export function meshTagged(
  sculpture: Sculpture,
  min: Vec3,
  max: Vec3,
  cell: number,
  relax = 1,
) {
  const geometry = meshField(sculpture, { min, max, cell, relax });
  const position = geometry.getAttribute('position');
  // One-hot over regions 1 to 4 (0 is what is left): interpolated across a
  // triangle, a region's edge is a soft line rather than the grid's steps
  const region = new Float32Array(position.count * 4);
  for (let v = 0; v < position.count; v += 1) {
    const tag = sculpture.tag(
      position.getX(v),
      position.getY(v),
      position.getZ(v),
    );
    if (tag >= 1 && tag <= 4) region[v * 4 + tag - 1] = 1;
  }
  geometry.setAttribute('region', new THREE.BufferAttribute(region, 4));
  return geometry;
}

/** An eyeball, its pupil looking along +x */
export function eyeGeometry(radius: number, [around, rings] = [40, 28]) {
  const g = new THREE.SphereGeometry(radius, around, rings);
  g.rotateZ(-Math.PI / 2);
  // A little wider at its sides, well clear of the iris: the opening's
  // corners reach past a round eyeball's, which left a dark gap there
  const position = g.getAttribute('position');
  for (let v = 0; v < position.count; v += 1) {
    const z = position.getZ(v);
    const side = smooth01((Math.abs(z) / radius - 0.55) / 0.4);
    position.setZ(v, z * (1 + 0.16 * side));
  }
  // Its normals kept round: recomputed, they split along the UV seam
  return g;
}

/** 0 below 0, 1 above 1, eased between */
const smooth01 = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
