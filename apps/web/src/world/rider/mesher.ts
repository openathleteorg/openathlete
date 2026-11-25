import * as THREE from 'three';

import type { Vec3 } from './sdf';

/**
 * Surface nets over a signed distance field: one vertex in every grid cell
 * the surface passes through, joined into quads across every edge it
 * crosses. Smooth and watertight, with no marching-cubes slivers. The
 * vertices are then pulled onto the true surface along the field's
 * gradient, and lit by the gradient too, so the shading is the shape's own
 * and not the grid's.
 *
 * Sparse: the field is first read on a grid four times coarser, and only
 * the coarse cells the surface may cross are refined. A body's surface
 * touches a few percent of its bounding box.
 */

export interface Field {
  distance(x: number, y: number, z: number): number;
}

/**
 * How open to the sky each vertex of a field's mesh is, 1 in the open to
 * about 0.3 deep in a fold: the field is read a little way out along the
 * normal, and where it has not grown as far as the step taken, something
 * else is close by (the other thigh, the arm against the chest). Soft
 * shade for the folds no light of the scene would give them, worked out
 * once and carried in the vertices
 */
export function occlusion(
  field: Field,
  geometry: THREE.BufferGeometry,
  reach: number,
): Float32Array {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const open = new Float32Array(position.count);
  const steps = [0.12, 0.3, 0.6, 1];
  for (let v = 0; v < position.count; v += 1) {
    const [x, y, z] = [position.getX(v), position.getY(v), position.getZ(v)];
    const [nx, ny, nz] = [normal.getX(v), normal.getY(v), normal.getZ(v)];
    let shade = 0;
    let weight = 0;
    steps.forEach((step, i) => {
      const h = step * reach;
      const d = field.distance(x + nx * h, y + ny * h, z + nz * h);
      // The nearer steps count for more: a fold is dark at its bottom
      const w = 1 / (i + 1);
      shade += w * Math.min(1, Math.max(0, (h - d) / h));
      weight += w;
    });
    open[v] = 1 - 0.7 * Math.min(1, (shade / weight) * 1.6);
  }
  return open;
}

export interface MeshOptions {
  min: Vec3;
  max: Vec3;
  /** Cell size, m */
  cell: number;
  /** Projection and relaxation passes */
  relax?: number;
}

const COARSE = 4;

export function meshField(
  field: Field,
  options: MeshOptions,
): THREE.BufferGeometry {
  const { min, max, cell: h } = options;
  const nx = Math.ceil((max[0] - min[0]) / h / COARSE) * COARSE + 1;
  const ny = Math.ceil((max[1] - min[1]) / h / COARSE) * COARSE + 1;
  const nz = Math.ceil((max[2] - min[2]) / h / COARSE) * COARSE + 1;
  const index = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const values = new Float32Array(nx * ny * nz).fill(Number.NaN);
  const value = (i: number, j: number, k: number) => {
    const at = index(i, j, k);
    let v = values[at];
    if (Number.isNaN(v)) {
      v = field.distance(min[0] + i * h, min[1] + j * h, min[2] + k * h);
      values[at] = v;
    }
    return v;
  };

  // Coarse pass: which blocks of 4³ cells the surface may cross. The
  // fields are near enough 1-Lipschitz; a margin covers where they are not
  const cx = (nx - 1) / COARSE;
  const cy = (ny - 1) / COARSE;
  const cz = (nz - 1) / COARSE;
  const reach = COARSE * h * 0.87 * 1.2;
  const active: number[] = [];
  for (let k = 0; k < cz; k += 1)
    for (let j = 0; j < cy; j += 1)
      for (let i = 0; i < cx; i += 1) {
        let near = false;
        let inside = false;
        let outside = false;
        for (let c = 0; c < 8 && !near; c += 1) {
          const v = value(
            (i + (c & 1)) * COARSE,
            (j + ((c >> 1) & 1)) * COARSE,
            (k + ((c >> 2) & 1)) * COARSE,
          );
          if (Math.abs(v) < reach) near = true;
          if (v < 0) inside = true;
          else outside = true;
        }
        if (near || (inside && outside)) active.push(i + cx * (j + cy * k));
      }

  // One vertex per crossed fine cell
  const vertexOf = new Int32Array(nx * ny * nz).fill(-1);
  const positions: number[] = [];
  const cellOf: number[] = [];
  const corner = new Float64Array(8);
  for (const block of active) {
    const bi = (block % cx) * COARSE;
    const bj = (Math.floor(block / cx) % cy) * COARSE;
    const bk = Math.floor(block / (cx * cy)) * COARSE;
    for (let k = bk; k < bk + COARSE; k += 1)
      for (let j = bj; j < bj + COARSE; j += 1)
        for (let i = bi; i < bi + COARSE; i += 1) {
          let mask = 0;
          for (let c = 0; c < 8; c += 1) {
            const v = value(
              i + (c & 1),
              j + ((c >> 1) & 1),
              k + ((c >> 2) & 1),
            );
            corner[c] = v;
            if (v < 0) mask |= 1 << c;
          }
          if (mask === 0 || mask === 255) continue;
          // The mean of the crossings on the cell's twelve edges
          let sx = 0;
          let sy = 0;
          let sz = 0;
          let n = 0;
          for (let e = 0; e < 12; e += 1) {
            const axis = e >> 2;
            const a = EDGES[e][0];
            const b = EDGES[e][1];
            const va = corner[a];
            const vb = corner[b];
            if (va < 0 === vb < 0) continue;
            const t = va / (va - vb);
            const ax = a & 1;
            const ay = (a >> 1) & 1;
            const az = (a >> 2) & 1;
            sx += ax + (axis === 0 ? t : 0);
            sy += ay + (axis === 1 ? t : 0);
            sz += az + (axis === 2 ? t : 0);
            n += 1;
          }
          vertexOf[index(i, j, k)] = positions.length / 3;
          positions.push(
            min[0] + (i + sx / n) * h,
            min[1] + (j + sy / n) * h,
            min[2] + (k + sz / n) * h,
          );
          cellOf.push(index(i, j, k));
        }
  }

  // A quad across every crossed edge, joining the four cells round it
  const indices: number[] = [];
  for (const at of cellOf) {
    const i = at % nx;
    const j = Math.floor(at / nx) % ny;
    const k = Math.floor(at / (nx * ny));
    const v0 = values[at];
    for (let axis = 0; axis < 3; axis += 1) {
      // The edge from this cell's min corner along the axis
      const ei = i + (axis === 0 ? 1 : 0);
      const ej = j + (axis === 1 ? 1 : 0);
      const ek = k + (axis === 2 ? 1 : 0);
      if (ei >= nx || ej >= ny || ek >= nz) continue;
      const v1 = value(ei, ej, ek);
      if (v0 < 0 === v1 < 0) continue;
      // The other two axes: the cells sharing this edge sit at -1 along them
      const u = (axis + 1) % 3;
      const w = (axis + 2) % 3;
      const step = (d: number) => (d === 0 ? 1 : d === 1 ? nx : nx * ny);
      const su = step(u);
      const sw = step(w);
      const coord = [i, j, k];
      if (coord[u] === 0 || coord[w] === 0) continue;
      const a = vertexOf[at];
      const b = vertexOf[at - su];
      const c = vertexOf[at - su - sw];
      const d = vertexOf[at - sw];
      if (a < 0 || b < 0 || c < 0 || d < 0) continue;
      // Facing out of the solid
      if (v0 < 0) indices.push(a, b, c, a, c, d);
      else indices.push(a, c, b, a, d, c);
    }
  }

  // Relax the grid's staircase a little, then put every vertex back on the
  // surface and take its normal from the field
  const count = positions.length / 3;
  const p = Float64Array.from(positions);
  const relax = options.relax ?? 2;
  if (relax > 0) {
    const neighbours: number[][] = Array.from({ length: count }, () => []);
    for (let t = 0; t < indices.length; t += 3)
      for (let e = 0; e < 3; e += 1) {
        const a = indices[t + e];
        const b = indices[t + ((e + 1) % 3)];
        neighbours[a].push(b);
        neighbours[b].push(a);
      }
    for (let pass = 0; pass < relax; pass += 1) {
      const q = Float64Array.from(p);
      for (let v = 0; v < count; v += 1) {
        const list = neighbours[v];
        if (!list.length) continue;
        let mx = 0;
        let my = 0;
        let mz = 0;
        for (const n of list) {
          mx += q[n * 3];
          my += q[n * 3 + 1];
          mz += q[n * 3 + 2];
        }
        p[v * 3] = q[v * 3] * 0.5 + (mx / list.length) * 0.5;
        p[v * 3 + 1] = q[v * 3 + 1] * 0.5 + (my / list.length) * 0.5;
        p[v * 3 + 2] = q[v * 3 + 2] * 0.5 + (mz / list.length) * 0.5;
      }
      project(field, p, h, 1);
    }
  } else project(field, p, h, 2);

  const normals = new Float32Array(count * 3);
  const g = new Float64Array(4);
  for (let v = 0; v < count; v += 1) {
    sample(field, p[v * 3], p[v * 3 + 1], p[v * 3 + 2], h * 0.3, g);
    const l = Math.hypot(g[1], g[2], g[3]) || 1;
    normals[v * 3] = g[1] / l;
    normals[v * 3 + 1] = g[2] / l;
    normals[v * 3 + 2] = g[3] / l;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(Float32Array.from(p), 3),
  );
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setIndex(
    count > 65535
      ? new THREE.Uint32BufferAttribute(indices, 1)
      : new THREE.Uint16BufferAttribute(indices, 1),
  );
  return geometry;
}

/**
 * The field's value and gradient at a point from four taps on a
 * tetrahedron (Quilez): two fewer than central differences
 */
function sample(
  field: Field,
  x: number,
  y: number,
  z: number,
  e: number,
  out: Float64Array,
) {
  const a = field.distance(x + e, y - e, z - e);
  const b = field.distance(x - e, y - e, z + e);
  const c = field.distance(x - e, y + e, z - e);
  const d = field.distance(x + e, y + e, z + e);
  out[0] = (a + b + c + d) / 4;
  out[1] = (a - b - c + d) / (4 * e);
  out[2] = (-a - b + c + d) / (4 * e);
  out[3] = (-a + b - c + d) / (4 * e);
}

/** Newton steps onto the zero set, along the gradient */
function project(field: Field, p: Float64Array, h: number, steps: number) {
  const e = h * 0.3;
  const g = new Float64Array(4);
  for (let v = 0; v < p.length; v += 3)
    for (let step = 0; step < steps; step += 1) {
      sample(field, p[v], p[v + 1], p[v + 2], e, g);
      const g2 = g[1] * g[1] + g[2] * g[2] + g[3] * g[3];
      if (g2 < 1e-8) break;
      // Never further than half a cell: a thin part must not collapse
      const s = Math.max(-h * 0.5, Math.min(h * 0.5, g[0] / g2));
      p[v] -= g[1] * s;
      p[v + 1] -= g[2] * s;
      p[v + 2] -= g[3] * s;
      if (Math.abs(g[0]) < h * 0.02) break;
    }
}

/** The 12 edges of a cell, as pairs of corners; edge e runs along axis e >> 2 */
const EDGES: [number, number][] = [
  [0, 1],
  [2, 3],
  [4, 5],
  [6, 7],
  [0, 2],
  [1, 3],
  [4, 6],
  [5, 7],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];
