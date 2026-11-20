import { describe, expect, it } from 'vitest';

import { Traffic, type TrafficRider, draftFactor } from './traffic';

/** Rides the riders on for `seconds`, at their speeds or their caps */
function ride(
  traffic: Traffic,
  riders: TrafficRider[],
  seconds: number,
  each?: (t: number) => void,
) {
  const dt = 1 / 30;
  for (let t = 0; t < seconds; t += dt) {
    traffic.update(riders, dt);
    for (const rider of riders)
      rider.distance += Math.min(rider.speed, traffic.cap(rider.id)) * dt;
    each?.(t);
  }
}

describe('the traffic on the road', () => {
  it('passes a slower rider on the left, smoothly, and comes back in', () => {
    const traffic = new Traffic();
    const fast: TrafficRider = {
      id: 'fast',
      kind: 'player',
      distance: 0,
      speed: 8,
      home: 0,
    };
    const slow: TrafficRider = {
      id: 'slow',
      kind: 'remote',
      distance: 20,
      speed: 7,
      home: 0,
    };
    let widest = 0;
    let fastestSideways = 0;
    let closest = Infinity;
    let sheltered = 1;
    ride(traffic, [fast, slow], 50, () => {
      sheltered = Math.min(sheltered, traffic.draft('fast'));
      widest = Math.min(widest, traffic.offset('fast'));
      fastestSideways = Math.max(
        fastestSideways,
        Math.abs(traffic.drift('fast')),
      );
      const gap = Math.abs(slow.distance - fast.distance);
      const across = Math.abs(traffic.offset('fast') - traffic.offset('slow'));
      if (gap < 2) closest = Math.min(closest, across);
    });
    // In the wheel before pulling out: the draft is felt
    expect(sheltered).toBeLessThan(0.9);
    // Out to the left, by about a bike's width and more
    expect(widest).toBeLessThan(-1.1);
    // Never through the other rider
    expect(closest).toBeGreaterThan(0.75);
    // No swerve
    expect(fastestSideways).toBeLessThan(1.15);
    // Past, and back on the line
    expect(fast.distance).toBeGreaterThan(slow.distance + 10);
    expect(Math.abs(traffic.offset('fast'))).toBeLessThan(0.1);
    // The one passed held their line
    expect(Math.abs(traffic.offset('slow'))).toBeLessThan(0.01);
  });

  it('keeps a bot in the wheel when the way out is taken', () => {
    const traffic = new Traffic();
    const bot: TrafficRider = {
      id: 'bot',
      kind: 'bot',
      distance: 0,
      speed: 10,
      home: 0,
    };
    const slow: TrafficRider = {
      id: 'slow',
      kind: 'remote',
      distance: 8,
      speed: 7,
      home: 0,
    };
    // Someone already riding out on the left, alongside the slow one
    const beside: TrafficRider = {
      id: 'beside',
      kind: 'remote',
      distance: 8,
      speed: 7,
      home: -1.3,
    };
    ride(traffic, [bot, slow, beside], 10);
    const gap = slow.distance - bot.distance;
    // Closed in to the wheel, and held there
    expect(gap).toBeGreaterThan(1.8);
    expect(gap).toBeLessThan(2.6);
    expect(traffic.cap('bot')).toBeCloseTo(7, 0);
  });

  it('measures gaps the short way round a loop', () => {
    const traffic = new Traffic();
    traffic.setLap(1000);
    const behind: TrafficRider = {
      id: 'a',
      kind: 'player',
      distance: 999.6,
      speed: 10,
      home: 0,
    };
    const front: TrafficRider = {
      id: 'b',
      kind: 'remote',
      distance: 1001,
      speed: 10,
      home: 0,
    };
    traffic.update([behind, front], 1 / 30);
    expect(traffic.draft('a')).toBeLessThan(0.85);
    expect(traffic.draft('b')).toBe(1);
  });
});

describe('the draft', () => {
  it('shelters most right behind, less with the gap and sideways', () => {
    // Wheels a few centimetres apart: centres a bike's length and a bit
    const close = draftFactor([{ gap: 1.9, offset: 0 }]);
    const far = draftFactor([{ gap: 6, offset: 0 }]);
    const aside = draftFactor([{ gap: 1.9, offset: 0.6 }]);
    expect(close).toBeCloseTo(0.73, 1);
    expect(far).toBeGreaterThan(close);
    expect(aside).toBeGreaterThan(close);
    expect(draftFactor([{ gap: 1.9, offset: 1 }])).toBe(1);
    // Nobody ahead, or behind only
    expect(draftFactor([])).toBe(1);
    expect(draftFactor([{ gap: -1, offset: 0 }])).toBe(1);
  });

  it('shelters more in a line, never past 35 %', () => {
    const one = draftFactor([{ gap: 2, offset: 0 }]);
    const line = draftFactor([
      { gap: 2, offset: 0 },
      { gap: 4, offset: 0 },
      { gap: 6, offset: 0 },
      { gap: 8, offset: 0 },
    ]);
    expect(line).toBeLessThan(one);
    expect(line).toBeGreaterThanOrEqual(0.65);
  });
});
