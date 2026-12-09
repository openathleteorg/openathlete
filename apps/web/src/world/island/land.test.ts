import { describe, expect, it } from 'vitest';

import { rng } from '../scene/random';
import { PARCEL, ParcelShape, parcelAt, parcelHash, parcelSeed } from './land';

describe('the parcels', () => {
  it('hashes each cell to the same two numbers in [0, 1]', () => {
    for (const [i, j] of [
      [0, 0],
      [-80, 79],
      [37, -12],
    ]) {
      const [a, b] = parcelHash(i, j);
      expect(parcelHash(i, j)).toEqual([a, b]);
      for (const v of [a, b]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });

  it('puts each seed in its own cell, inside its own parcel', () => {
    for (let i = -5; i < 5; i += 1)
      for (let j = -5; j < 5; j += 1) {
        const [x, z] = parcelSeed(i, j);
        expect(Math.floor(x / PARCEL)).toBe(i);
        expect(Math.floor(z / PARCEL)).toBe(j);
        const parcel = parcelAt(x, z);
        expect([parcel.i, parcel.j]).toEqual([i, j]);
        expect(parcel.edge).toBeGreaterThan(0);
      }
  });

  it('agrees with the parcel polygons on where every border is', () => {
    const random = rng(7);
    for (let n = 0; n < 400; n += 1) {
      const x = (random() - 0.5) * 2000;
      const z = (random() - 0.5) * 2000;
      const parcel = parcelAt(x, z);
      const shape = new ParcelShape(parcel.i, parcel.j);
      expect(shape.edge(x, z)).toBeCloseTo(parcel.edge, 6);
    }
  });

  it('draws polygons whose corners lie on the border, each side naming its neighbour', () => {
    const shape = new ParcelShape(3, -4);
    expect(shape.corners.length).toBeGreaterThanOrEqual(4);
    for (const [x, z] of shape.corners)
      expect(shape.edge(x, z)).toBeCloseTo(0, 6);
    for (let k = 0; k < shape.corners.length; k += 1) {
      const [ni, nj] = shape.across[k];
      // Just across the middle of the side lies the neighbour it names
      const [ax, az] = shape.corners[k];
      const [bx, bz] = shape.corners[(k + 1) % shape.corners.length];
      const [sx, sz] = shape.seed;
      const mx = (ax + bx) / 2;
      const mz = (az + bz) / 2;
      const out = parcelAt(mx + (mx - sx) * 0.02, mz + (mz - sz) * 0.02);
      expect([out.i, out.j]).toEqual([ni, nj]);
    }
  });
});
