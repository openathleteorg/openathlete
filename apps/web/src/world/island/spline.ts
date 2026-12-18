/**
 * Centripetal Catmull-Rom: a smooth curve through control points with no
 * cusps or self-intersections between them (Yuksel, Schaefer & Keyser 2011).
 * Barry and Goldman's pyramidal form with knot spacing |Δ|^0.5.
 */
export function centripetal(
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
  p3: [number, number],
  t: number,
): [number, number] {
  // Barry and Goldman's pyramidal form with knot spacing |Δ|^0.5
  const knot = (a: [number, number], b: [number, number], ti: number) =>
    ti + Math.max(1e-6, Math.hypot(b[0] - a[0], b[1] - a[1]) ** 0.5);
  const t0 = 0;
  const t1 = knot(p0, p1, t0);
  const t2 = knot(p1, p2, t1);
  const t3 = knot(p2, p3, t2);
  const u = t1 + (t2 - t1) * t;
  const lerp = (
    a: [number, number],
    b: [number, number],
    ta: number,
    tb: number,
  ): [number, number] => {
    const w = (u - ta) / (tb - ta);
    return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w];
  };
  const a1 = lerp(p0, p1, t0, t1);
  const a2 = lerp(p1, p2, t1, t2);
  const a3 = lerp(p2, p3, t2, t3);
  const b1 = lerp(a1, a2, t0, t2);
  const b2 = lerp(a2, a3, t1, t3);
  return lerp(b1, b2, t1, t2);
}
