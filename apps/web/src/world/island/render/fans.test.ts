import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { mendNormals } from './fans';

describe('mendNormals', () => {
  it('gives a normal to a vertex only flat triangles meet', () => {
    // A triangle, and a second one squashed to a line on a fourth point
    const shape = new THREE.BufferGeometry();
    shape.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 0, 1, 2, 0, 0], 3),
    );
    shape.setIndex([0, 2, 1, 1, 3, 3]);
    shape.computeVertexNormals();
    const normals = shape.getAttribute('normal');
    expect(Math.hypot(normals.getX(3), normals.getY(3), normals.getZ(3))).toBe(
      0,
    );
    const own = new THREE.Float32BufferAttribute(
      [0, 1, 0, 0, 1, 0, 0, 1, 0, 0.6, 0.8, 0],
      3,
    );
    mendNormals(normals, own);
    expect([normals.getX(3), normals.getY(3)]).toEqual([
      expect.closeTo(0.6),
      expect.closeTo(0.8),
    ]);
    // The others are left as worked out
    expect(normals.getY(0)).toBeCloseTo(1);
    for (let v = 0; v < normals.count; v += 1)
      expect(
        Math.hypot(normals.getX(v), normals.getY(v), normals.getZ(v)),
      ).toBeCloseTo(1);
  });

  it('points up when the vertex never had one', () => {
    const normals = new THREE.Float32BufferAttribute([0, 0, 0], 3);
    mendNormals(normals);
    expect([normals.getX(0), normals.getY(0), normals.getZ(0)]).toEqual([
      0, 1, 0,
    ]);
  });
});
