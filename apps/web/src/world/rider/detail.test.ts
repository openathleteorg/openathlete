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

  it("builds the world's bike light: round wheels, few draws", () => {
    const bike = buildBike(DEFAULT_BIKE, 'game');
    expect(triangles(bike.object)).toBeLessThan(20000);
    const meshes: THREE.Mesh[] = [];
    bike.object.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) meshes.push(child as THREE.Mesh);
    });
    // The plain materials drawn as one per moving group
    expect(meshes.length).toBeLessThanOrEqual(13);
    expect(meshes.filter((m) => m.name.endsWith(':hardware'))).toHaveLength(6);
    // A tyre built round, not reduced out of round: every vertex of its
    // tread on the wheel's circle, to the tolerance
    const tyre = meshes.find((m) => m.name === 'rear-wheel:rubber')!;
    const p = tyre.geometry.getAttribute('position');
    let crown = 0;
    for (let v = 0; v < p.count; v += 1)
      crown = Math.max(crown, Math.hypot(p.getX(v), p.getY(v)));
    expect(crown).toBeCloseTo(bike.fit.wheelRadius, 2);
    const rim = new Set<number>();
    for (let v = 0; v < p.count; v += 1)
      if (Math.hypot(p.getX(v), p.getY(v)) > crown - 1e-5)
        rim.add(Math.round(Math.atan2(p.getY(v), p.getX(v)) * 1000));
    expect(rim.size).toBeGreaterThanOrEqual(32);
    // The paint can still be told from the rest, to repaint it
    expect(meshes.some((m) => m.name === 'frame:paint')).toBe(true);
    bike.dispose();
  }, 60000);
});
