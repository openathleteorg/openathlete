import { describe, expect, it } from 'vitest';

import { MARTIN_CRR_ASPHALT, steadySpeed } from '../physics/cycling-model';
import type { Route } from '../route/route';
import type { ErgInterval, ErgPlan } from './erg-plan';
import { initialSession } from './erg-session';
import { GATES_AHEAD, projectGates } from './gates';

const flat: Route = {
  id: 'flat',
  name: 'Flat',
  loop: false,
  points: [
    { distanceM: 0, elevationM: 0 },
    { distanceM: 50000, elevationM: 0 },
  ],
} as Route;
const rider = { massKg: 83, cda: 0.32, crr: MARTIN_CRR_ASPHALT };

const step = (end: ErgInterval['end'], watts: number | null): ErgInterval => ({
  key: Math.random().toString(),
  stepType: 'ACTIVE' as ErgInterval['stepType'],
  name: null,
  notes: null,
  end,
  target:
    watts === null
      ? { kind: 'free' }
      : { kind: 'power', startW: watts, endW: watts, rangeW: null },
  cadenceRpm: null,
  heartRateBpm: null,
  repeat: null,
});
const plan = (intervals: ErgInterval[]): ErgPlan => ({
  intervals,
  timedSeconds: 0,
  hasPower: true,
});

describe('the gates of a session', () => {
  it('puts the end of a timed step where its power takes the rider', () => {
    const v = steadySpeed(200, rider, { grade: 0, airDensity: 1.2 });
    const session = plan([
      step({ type: 'time', seconds: 60 }, 200),
      step({ type: 'time', seconds: 60 }, 300),
    ]);
    const [gate] = projectGates(
      session,
      initialSession(session),
      flat,
      rider,
      1000,
      v,
    );
    expect(gate.index).toBe(1);
    expect(gate.distanceM).toBeCloseTo(1000 + v * 60, -1);
  });

  it('counts what is left of the step under way', () => {
    const session = plan([
      step({ type: 'distance', meters: 500 }, 200),
      step({ type: 'distance', meters: 300 }, 250),
      step({ type: 'distance', meters: 300 }, 150),
    ]);
    const state = { ...initialSession(session), intervalDistanceM: 420 };
    const gates = projectGates(session, state, flat, rider, 2000, 9);
    expect(gates.map((g) => Math.round(g.distanceM))).toEqual([2080, 2380]);
  });

  it('shows several gates for tight intervals, none past the reach', () => {
    const repeats = Array.from({ length: 20 }, (_, i) =>
      step({ type: 'time', seconds: 30 }, i % 2 ? 150 : 350),
    );
    const session = plan(repeats);
    const gates = projectGates(
      session,
      initialSession(session),
      flat,
      rider,
      0,
      9,
    );
    expect(gates.length).toBeGreaterThan(3);
    for (const gate of gates)
      expect(gate.distanceM).toBeLessThanOrEqual(GATES_AHEAD);
    // In order, each further than the last
    for (let i = 1; i < gates.length; i += 1)
      expect(gates[i].distanceM).toBeGreaterThan(gates[i - 1].distanceM);
  });

  it('stops at a step ended by the lap button', () => {
    const session = plan([
      step({ type: 'distance', meters: 200 }, 200),
      step({ type: 'manual' }, 200),
      step({ type: 'distance', meters: 200 }, 200),
    ]);
    const gates = projectGates(
      session,
      initialSession(session),
      flat,
      rider,
      0,
      9,
    );
    expect(gates).toHaveLength(1);
  });
});
