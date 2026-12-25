import { alignHeartrate } from './manual-track-import';

describe('alignHeartrate', () => {
  const time = Array.from({ length: 100 }, (_, i) => i * 10);

  it('keeps the heart rate around a gap of several minutes', () => {
    // Read every 10 s, lost for 300 s in the middle: 70 % of the points
    const readings = time.map((t) => (t > 300 && t <= 600 ? null : 150));
    const { values, incomplete } = alignHeartrate(readings, time);
    expect(incomplete).toBe(false);
    expect(values![30]).toBe(150);
    expect(values![36]).toBe(150); // held for a minute
    expect(values![37]).toBe(0); // then no reading
    expect(values![60]).toBe(0);
    expect(values![61]).toBe(150);
  });

  it('leaves it out when most of the session has none', () => {
    const readings = time.map((t) => (t < 300 ? 150 : null));
    expect(alignHeartrate(readings, time)).toEqual({
      values: undefined,
      incomplete: true,
    });
  });
});
