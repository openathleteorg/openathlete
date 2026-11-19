import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildBike } from './bike';
import { BUDGETS, budgetOf, prepareDetail, reduce } from './detail';
import { buildRider } from './rider';
import { DEFAULT_BIKE, DEFAULT_RIDER } from './spec';

/** Visible triangles under an object */
function triangles(object: THREE.Object3D) {
  let total = 0;
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible) return;
    const g = mesh.geometry;
    total += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
  });
  return total;
}

describe('detail', () => {
  beforeAll(() => prepareDetail());

  it('leaves the source untouched at full detail', () => {
    const source = new THREE.SphereGeometry(1, 64, 32);
    expect(reduce(source, budgetOf('head', 'full'))).toBe(source);
  });

  it('reduces to the budget, keeping every attribute', () => {
    const source = new THREE.SphereGeometry(1, 128, 64);
    const skin = new Float32Array(source.getAttribute('position').count * 4);
    source.setAttribute('skinWeight', new THREE.BufferAttribute(skin, 4));
    const reduced = reduce(source, { triangles: 2000, error: 0.01 });
    expect(reduced.getIndex()!.count / 3).toBeLessThanOrEqual(2000);
    expect(Object.keys(reduced.attributes).sort()).toEqual(
      Object.keys(source.attributes).sort(),
    );
  });

  it('keeps the rider and the bike within their budgets', () => {
    for (const detail of ['high', 'low'] as const) {
      const rider = buildRider(DEFAULT_RIDER, detail);
      const bike = buildBike(DEFAULT_BIKE, detail);
      // Head, body, hands and shoes at their budgets; gear (a road
      // helmet's fins keep it near 21k), hair and eyes on top of them
      const parts =
        BUDGETS.head[detail] +
        BUDGETS.body[detail] +
        2 * BUDGETS.hand[detail] +
        2 * BUDGETS.shoe[detail];
      expect(triangles(rider.object)).toBeLessThan(parts + 46000);
      expect(triangles(bike.object)).toBeLessThan(
        detail === 'high' ? 110000 : 75000,
      );
      rider.dispose();
      bike.dispose();
    }
  }, 120000);
});
