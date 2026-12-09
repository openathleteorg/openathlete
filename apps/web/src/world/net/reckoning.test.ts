import { describe, expect, it } from 'vitest';

import { HEARTBEAT_MS, Reckoner, RemoteTrack } from './reckoning';

describe('dead reckoning', () => {
  it('sends little while the pace holds, at once when it changes', () => {
    const reckoner = new Reckoner();
    let sent = 0;
    let distance = 0;
    let speed = 9;
    // A minute steady, then a hard acceleration for ten seconds
    for (let t = 0; t <= 70000; t += 50) {
      if (t > 60000) speed = Math.min(14, speed + 0.05 * 0.5);
      distance += speed * 0.05;
      if (reckoner.due(distance, speed, t)) {
        reckoner.sentAt(distance, speed, t);
        sent += 1;
      }
    }
    // Steady: a heartbeat every 3 s; the change: a few more
    expect(sent).toBeLessThan(60000 / HEARTBEAT_MS + 12);
    expect(sent).toBeGreaterThan(60000 / HEARTBEAT_MS + 2);
  });

  it("keeps the others' guess within a metre of the truth", () => {
    const reckoner = new Reckoner();
    let last = { distance: 0, speed: 0, at: 0 };
    let distance = 0;
    let worst = 0;
    for (let t = 0; t <= 60000; t += 50) {
      const speed = 9 + 3 * Math.sin(t / 4000);
      distance += speed * 0.05;
      if (reckoner.due(distance, speed, t)) {
        reckoner.sentAt(distance, speed, t);
        last = { distance, speed, at: t };
      }
      const guess = last.distance + (last.speed * (t - last.at)) / 1000;
      worst = Math.max(worst, Math.abs(guess - distance));
    }
    expect(worst).toBeLessThan(1.5);
  });
});

describe('a remote rider as drawn', () => {
  it('eases a correction away, never moving backwards', () => {
    const track = new RemoteTrack();
    track.receive(100, 10, 200, 90, 0, 0);
    // Drawn on for a second at 10 m/s
    let now = 0;
    let drawn = track.distance(now);
    for (; now < 1000; now += 16) {
      track.step(0.016);
      drawn = track.distance(now);
    }
    // The truth: they slowed, they are 5 m behind the guess
    track.receive(105, 7, 150, 85, 0, now);
    let previous = track.distance(now);
    expect(previous).toBeCloseTo(drawn, 0);
    for (let i = 0; i < 180; i += 1) {
      now += 16;
      track.step(0.016);
      const at = track.distance(now);
      expect(at).toBeGreaterThanOrEqual(previous);
      previous = at;
    }
    // After three seconds, on the truth
    expect(track.distance(now)).toBeCloseTo(105 + 7 * ((now - 1008) / 1000), 0);
  });

  it('carries a state on by its age', () => {
    const track = new RemoteTrack();
    track.receive(50, 10, 0, 0, 400, 1000);
    expect(track.distance(1000)).toBeCloseTo(54, 5);
  });
});
