import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import {
  builtWithin,
  circle,
  revolve,
  sidesFor,
  sweep,
  withTolerance,
} from './sweep';

const triangles = (g: THREE.BufferGeometry) => g.getIndex()!.count / 3;

/** How far the mid-edge of a rim of `n` sides is inside its circle, m */
const sagitta = (radius: number, n: number) =>
  radius * (1 - Math.cos(Math.PI / n));

describe('the build tolerance', () => {
  it('is 0 unless a build asks for one, and is given back after', () => {
    expect(builtWithin()).toBe(0);
    expect(sidesFor(0.34, 128)).toBe(128);
    const inside = withTolerance(0.0015, () => builtWithin());
    expect(inside).toBe(0.0015);
    expect(() =>
      withTolerance(0.002, () => {
        throw new Error('a part failed');
      }),
    ).toThrow();
    expect(builtWithin()).toBe(0);
  });

  it('gives a circle the sides that keep it within the tolerance', () => {
    withTolerance(0.0015, () => {
      const wheel = sidesFor(0.34, 200);
      expect(wheel).toBeLessThan(40);
      expect(sagitta(0.34, wheel)).toBeLessThanOrEqual(0.0015);
      // A cable: never fewer than a tube's five sides
      expect(sidesFor(0.002, 12)).toBe(5);
      // Never more than written
      expect(sidesFor(10, 16)).toBe(16);
    });
  });

  it('turns a tyre round and light, its tread where the shader expects it', () => {
    const profile: [number, number][] = Array.from({ length: 41 }, (_, i) => {
      const a = (i / 40) * Math.PI;
      return [0.32 + Math.sin(a) * 0.014, Math.cos(a) * 0.014];
    });
    const fine = revolve(profile, { segments: 200 });
    const light = withTolerance(0.0015, () =>
      revolve(profile, { segments: 200 }),
    );
    expect(triangles(light)).toBeLessThan(triangles(fine) / 15);
    // Still a wheel: the tread's vertices on its circle, the crown kept
    const p = light.getAttribute('position');
    const uv = light.getAttribute('uv');
    let crown = 0;
    for (let v = 0; v < p.count; v += 1) {
      const r = Math.hypot(p.getX(v), p.getY(v));
      crown = Math.max(crown, r);
      expect(uv.getY(v)).toBeGreaterThanOrEqual(0);
      expect(uv.getY(v)).toBeLessThanOrEqual(1);
    }
    expect(crown).toBeCloseTo(0.334, 3);
  });

  it('keeps the rings a paint edge needs, doubled', () => {
    const red = new THREE.Color(1, 0, 0);
    const white = new THREE.Color(1, 1, 1);
    const band = withTolerance(0.0015, () =>
      revolve(
        [
          [0.3, -0.02],
          [0.3, 0.02],
        ],
        {
          segments: 64,
          colour: (v) => (v > 0.4 && v < 0.6 ? red : white),
          breaks: [0.4, 0.6],
        },
      ),
    );
    const colours = band.getAttribute('color');
    const p = band.getAttribute('position');
    let reds = 0;
    for (let v = 0; v < colours.count; v += 1)
      if (colours.getY(v) < 0.5) {
        reds += 1;
        expect(Math.abs(p.getZ(v))).toBeCloseTo(0.004, 4);
      }
    expect(reds).toBeGreaterThan(0);
  });

  it('sweeps a straight tube with two rings, a bent one with what it needs', () => {
    const tube = (path: THREE.Vector3[]) =>
      sweep(path, () => circle(0.016, 24));
    const straight = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.5, 0, 0)];
    const bent = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.1, 0.06, 0),
      new THREE.Vector3(0.2, 0, 0),
    ];
    const fine = tube(straight);
    const [light, curved] = withTolerance(0.0015, () => [
      tube(straight),
      tube(bent),
    ]);
    const sides = withTolerance(0.0015, () => sidesFor(0.016, 24));
    expect(triangles(light)).toBe(sides * 2);
    expect(triangles(light)).toBeLessThan(triangles(fine) / 50);
    expect(triangles(curved)).toBeGreaterThan(triangles(light) * 3);
    // The bend followed to the tolerance: its top is where the path's is
    const p = curved.getAttribute('position');
    let top = -Infinity;
    for (let v = 0; v < p.count; v += 1) top = Math.max(top, p.getY(v));
    expect(top).toBeGreaterThan(0.06 + 0.016 - 0.004);
  });
});
