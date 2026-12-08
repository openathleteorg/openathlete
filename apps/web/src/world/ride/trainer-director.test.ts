import { describe, expect, it, vi } from 'vitest';

import type { TrainerControl } from '../devices/drivers';
import { riderSetup } from './ride-sim';
import { TrainerDirector } from './trainer-director';

function fakeControl(erg = true, simulation = true) {
  return {
    erg,
    simulation,
    powerRange: null,
    setTargetPower: vi.fn(),
    setSimulation: vi.fn(),
  } satisfies TrainerControl;
}

const input = {
  dtS: 0.1,
  targetW: 200 as number | null,
  intervalIndex: 0,
  urgent: false,
  grade: 0.05,
  elevationM: 0,
};

describe('TrainerDirector', () => {
  it('holds ERG targets and sends a ramp at most once a second', () => {
    const control = fakeControl();
    const director = new TrainerDirector(riderSetup(70));
    // 2 s of a ramp in 1/8 s frames: the first target, then one a second
    for (let i = 0; i < 16; i += 1)
      director.update(control, { ...input, dtS: 0.125, targetW: 200 + i });
    expect(control.setTargetPower.mock.calls.map(([w]) => w)).toEqual([
      200, 208,
    ]);
    expect(control.setSimulation).not.toHaveBeenCalled();
  });

  it('sends a new interval at once', () => {
    const control = fakeControl();
    const director = new TrainerDirector(riderSetup(70));
    director.update(control, input);
    director.update(control, { ...input, targetW: 300, intervalIndex: 1 });
    expect(control.setTargetPower).toHaveBeenLastCalledWith(300);
  });

  it('rides the road at half the grade when the session is free', () => {
    const control = fakeControl();
    const director = new TrainerDirector(riderSetup(70));
    director.update(control, { ...input, targetW: null });
    expect(control.setSimulation).toHaveBeenCalledWith(
      expect.objectContaining({ gradePercent: 2.5, crr: 0.0032 }),
    );
    // Same grade: nothing more to say
    for (let i = 0; i < 20; i += 1)
      director.update(control, { ...input, targetW: null });
    expect(control.setSimulation).toHaveBeenCalledTimes(1);
  });

  it('sends the road again after an ERG interval', () => {
    const control = fakeControl();
    const director = new TrainerDirector(riderSetup(70));
    director.update(control, { ...input, targetW: null });
    director.update(control, input);
    for (let i = 0; i < 11; i += 1)
      director.update(control, { ...input, targetW: null, intervalIndex: 1 });
    expect(control.setSimulation).toHaveBeenCalledTimes(2);
  });

  it('falls back to SIM on a trainer without ERG', () => {
    const control = fakeControl(false, true);
    const director = new TrainerDirector(riderSetup(70));
    director.update(control, input);
    expect(control.setTargetPower).not.toHaveBeenCalled();
    expect(control.setSimulation).toHaveBeenCalled();
  });
});
