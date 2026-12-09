import { describe, expect, it } from 'vitest';

import { FTMS_OP } from './parsers/ftms';
import { SensorHub } from './sensor-hub';
import { VirtualTrainer, VirtualTransport } from './virtual';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup() {
  let now = 0;
  const trainer = new VirtualTrainer();
  const hub = new SensorHub(new VirtualTransport(trainer), () => now);
  const advance = async (seconds: number) => {
    for (let t = 0; t < seconds; t += 0.25) {
      now += 0.25;
      trainer.tick(0.25);
      await flush();
    }
  };
  return { trainer, hub, advance };
}

describe('SensorHub with an FTMS trainer', () => {
  it('connects and reads power and cadence', async () => {
    const { trainer, hub, advance } = setup();
    trainer.state.powerW = 220;
    trainer.state.cadenceRpm = 85;
    await hub.connect('trainer');
    expect(hub.getSnapshot().slots.trainer).toMatchObject({
      status: 'connected',
      protocol: 'ftms',
    });
    await advance(5);
    expect(hub.metrics().powerW).toBe(220);
    expect(hub.metrics().cadenceRpm).toBe(85);
  });

  it('takes control before the first ERG target, then holds it', async () => {
    const { trainer, hub, advance } = setup();
    await hub.connect('trainer');
    const control = hub.getSnapshot().control!;
    expect(control.erg).toBe(true);
    control.setTargetPower(250);
    await advance(3);
    expect(trainer.state.commands.slice(0, 3)).toEqual([
      FTMS_OP.REQUEST_CONTROL,
      FTMS_OP.START_OR_RESUME,
      FTMS_OP.SET_TARGET_POWER,
    ]);
    expect(trainer.state.targetPowerW).toBe(250);
    expect(hub.metrics().powerW).toBe(250);
  });

  it('sends only the latest of commands queued behind one in flight', async () => {
    const { trainer, hub, advance } = setup();
    await hub.connect('trainer');
    const control = hub.getSnapshot().control!;
    control.setTargetPower(200);
    control.setTargetPower(210);
    control.setTargetPower(220);
    await advance(1);
    const targets = trainer.state.commands.filter(
      (op) => op === FTMS_OP.SET_TARGET_POWER,
    );
    expect(targets.length).toBe(1);
    expect(trainer.state.targetPowerW).toBe(220);
  });

  it('sends the grade in SIM mode', async () => {
    const { trainer, hub, advance } = setup();
    await hub.connect('trainer');
    hub.getSnapshot().control!.setSimulation({
      windSpeedMs: 0,
      gradePercent: 6.5,
      crr: 0.0032,
      windResistanceKgM: 0.2,
    });
    await advance(1);
    expect(trainer.state.gradePercent).toBe(6.5);
  });

  it('prefers the strap for heart rate and forgets a silent sensor', async () => {
    const { trainer, hub, advance } = setup();
    trainer.state.heartRateBpm = 142;
    await hub.connect('trainer');
    await hub.connect('heartRate');
    await advance(1);
    expect(hub.metrics().heartRateBpm).toBe(142);
    hub.disconnect('heartRate');
    // The trainer sends no heart rate of its own
    expect(hub.metrics().heartRateBpm).toBeNull();
  });

  it('shows no power once the legs stop', async () => {
    const { trainer, hub, advance } = setup();
    await hub.connect('trainer');
    await advance(2);
    trainer.state.cadenceRpm = 0;
    await advance(5);
    expect(hub.metrics().powerW).toBe(0);
  });
});
