import { describe, expect, it } from 'vitest';

import { ByteReader, ByteWriter } from './bytes';
import { FecTrainer, WahooTrainer, createDevice } from './drivers';
import { CHARACTERISTIC, PROPRIETARY, SERVICE } from './gatt';
import {
  FEC_PAGE,
  FecStream,
  fecMessage,
  fecTargetPower,
  fecTrackResistance,
  fecWindResistance,
  parseFecPage,
} from './parsers/fec';
import { WAHOO_OP, wahooGrade, wahooSim } from './parsers/wahoo';
import type { Characteristic, Peripheral } from './transport';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class FakeCharacteristic implements Characteristic {
  readonly writes: number[][] = [];
  private readonly listeners = new Set<(value: DataView) => void>();
  constructor(
    readonly uuid: string,
    private readonly onWrite?: (value: Uint8Array) => void,
  ) {}
  async read() {
    return new DataView(new ArrayBuffer(0));
  }
  async write(value: Uint8Array) {
    this.writes.push([...value]);
    this.onWrite?.(value);
  }
  async subscribe(listener: (value: DataView) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  notify(bytes: number[]) {
    const value = new DataView(Uint8Array.from(bytes).buffer);
    for (const listener of this.listeners) listener(value);
  }
}

function peripheral(
  gatt: Record<string, FakeCharacteristic[]>,
): Peripheral & { gatt: typeof gatt } {
  return {
    gatt,
    id: 'x',
    name: 'Trainer',
    async hasService(service) {
      return service in gatt;
    },
    async characteristic(service, uuid) {
      return gatt[service]?.find((c) => c.uuid === uuid) ?? null;
    },
    onDisconnect: () => () => {},
    async reconnect() {},
    disconnect() {},
  };
}

/** A broadcast FE-C message, as a Tacx trainer notifies it */
function broadcast(page: number[]) {
  const bytes = [0xa4, 9, 0x4e, 5, ...page];
  return [...bytes, bytes.reduce((a, b) => a ^ b, 0)];
}

const trainerData = (cadence: number, power: number) =>
  broadcast([
    FEC_PAGE.TRAINER_DATA,
    1,
    cadence,
    0,
    0,
    power & 0xff,
    (power >> 8) & 0x0f,
    0x30,
  ]);

describe('FE-C pages', () => {
  it('frames a page with its checksum', () => {
    // Target power 200 W = 800 quarter watts
    const body = [0xa4, 9, 0x4f, 5, 0x31, 0xff, 0xff, 0xff, 0xff, 0xff];
    const frame = [...body, 0x20, 0x03];
    expect([...fecTargetPower(200)]).toEqual([
      ...frame,
      frame.reduce((a, b) => a ^ b, 0),
    ]);
  });

  it('encodes the road: grade offset by −200 %, Crr in 5·10⁻⁵', () => {
    const page = [...fecTrackResistance(5, 0.004)].slice(4, 12);
    // (5 + 200) / 0.01 = 20500 = 0x5014
    expect(page).toEqual([0x33, 0xff, 0xff, 0xff, 0xff, 0x14, 0x50, 80]);
    const down = [...fecTrackResistance(-3.5, 0.004)].slice(9, 11);
    expect(down[0] | (down[1] << 8)).toBe(19650);
  });

  it('sends air as Cd·A·ρ, twice FTMS’s coefficient', () => {
    const page = [...fecWindResistance(0.255, 0)].slice(4, 12);
    expect(page[5]).toBe(51); // 0.51 kg/m, the profile's default
    expect(page[6]).toBe(127); // no wind
  });

  it('reads power, cadence, speed and heart rate', () => {
    expect(parseFecPage(trainerData(92, 0x1f4).slice(4, 12))).toEqual({
      powerW: 500,
      cadenceRpm: 92,
    });
    // 8.333 m/s = 30 km/h, 141 bpm
    const general = broadcast([0x10, 25, 0, 0, 0x8d, 0x20, 141, 0x30]);
    expect(parseFecPage(general.slice(4, 12))).toEqual({
      speedKmh: expect.closeTo(30, 1),
      heartRateBpm: 141,
    });
  });

  it('takes messages split, joined and among noise', () => {
    const stream = new FecStream();
    const a = trainerData(80, 200);
    const b = trainerData(81, 210);
    expect(stream.push(Uint8Array.from(a.slice(0, 5)))).toEqual([]);
    expect(
      stream.push(Uint8Array.from([...a.slice(5), 0x00, 0xa4, ...b])),
    ).toEqual([
      { powerW: 200, cadenceRpm: 80 },
      { powerW: 210, cadenceRpm: 81 },
    ]);
    // A corrupted message is dropped, the next one still read
    const bad = [...a];
    bad[9] ^= 0xff;
    expect(stream.push(Uint8Array.from([...bad, ...b]))).toEqual([
      { powerW: 210, cadenceRpm: 81 },
    ]);
  });

  it('keeps the frame of an acknowledged message valid', () => {
    const message = fecMessage([0x30, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 40]);
    const sum = [...message.slice(0, 12)].reduce((a, b) => a ^ b, 0);
    expect(message[12]).toBe(sum);
  });
});

describe('Tacx FE-C trainer', () => {
  function tacx() {
    const notify = new FakeCharacteristic(PROPRIETARY.TACX_FEC_NOTIFY);
    const write = new FakeCharacteristic(PROPRIETARY.TACX_FEC_WRITE);
    const device = peripheral({
      [PROPRIETARY.TACX_FEC]: [notify, write],
      // Tacx trainers show Cycling Power too: FE-C must win for control
      [SERVICE.CYCLING_POWER]: [
        new FakeCharacteristic(CHARACTERISTIC.CYCLING_POWER_MEASUREMENT),
      ],
    });
    const pages = () => write.writes.map((w) => w[4]);
    return { notify, write, device, pages };
  }

  it('is picked over Cycling Power, reads its pages, and holds ERG', async () => {
    const { notify, device, pages, write } = tacx();
    const trainer = await createDevice('trainer', device);
    expect(trainer).toBeInstanceOf(FecTrainer);
    expect(trainer.protocol).toBe('fe-c');
    const readings: unknown[] = [];
    trainer.onReading((r) => readings.push(r));
    notify.notify(trainerData(88, 250));
    expect(readings).toEqual([{ powerW: 250, cadenceRpm: 88 }]);

    trainer.control!.setTargetPower(260);
    await wait(0);
    expect(pages()).toEqual([FEC_PAGE.TARGET_POWER]);
    const last = write.writes.at(-1)!;
    expect((last[10] | (last[11] << 8)) / 4).toBe(260);
    trainer.stop();
  });

  it('paces commands, and only the latest road waits', async () => {
    const { device, pages, write } = tacx();
    const trainer = await createDevice('trainer', device);
    const road = (grade: number) => ({
      windSpeedMs: 0,
      gradePercent: grade,
      crr: 0.004,
      windResistanceKgM: 0.25,
      massKg: 80,
    });
    trainer.control!.setSimulation(road(1));
    trainer.control!.setSimulation(road(2));
    trainer.control!.setSimulation(road(3));
    await wait(0);
    // Rider first, nothing else yet: one command per gap
    expect(pages()).toEqual([FEC_PAGE.USER_CONFIGURATION]);
    await wait(800);
    expect(pages()).toEqual([
      FEC_PAGE.USER_CONFIGURATION,
      FEC_PAGE.WIND_RESISTANCE,
      FEC_PAGE.TRACK_RESISTANCE,
    ]);
    const track = write.writes.at(-1)!;
    expect((track[9] | (track[10] << 8)) / 100 - 200).toBeCloseTo(3);
    // Rider: 80 kg minus the 9 kg bike, in 0.01 kg
    const rider = write.writes[0];
    expect((rider[5] | (rider[6] << 8)) / 100).toBe(71);

    // Same air and weight: only the road goes out
    trainer.control!.setSimulation(road(4));
    await wait(300);
    expect(pages().slice(3)).toEqual([FEC_PAGE.TRACK_RESISTANCE]);
    trainer.stop();
  });
});

describe('Wahoo trainer (before FTMS)', () => {
  function kickr() {
    const power = new FakeCharacteristic(
      CHARACTERISTIC.CYCLING_POWER_MEASUREMENT,
    );
    const control: FakeCharacteristic = new FakeCharacteristic(
      PROPRIETARY.WAHOO_TRAINER,
      // Answers each command a little later, as the trainer would
      (value) => setTimeout(() => control.notify([0x01, value[0]]), 5),
    );
    const device = peripheral({ [SERVICE.CYCLING_POWER]: [power, control] });
    const ops = () => control.writes.map((w) => w[0]);
    return { power, control, device, ops };
  }

  it('unlocks, then rides ERG and SIM, one command per answer', async () => {
    const { power, control, device, ops } = kickr();
    const trainer = await createDevice('trainer', device);
    expect(trainer).toBeInstanceOf(WahooTrainer);
    expect(trainer.protocol).toBe('wahoo');

    const readings: { powerW?: number }[] = [];
    trainer.onReading((r) => readings.push(r));
    power.notify([...new ByteWriter().uint16(0).sint16(215).build()]);
    expect(readings[0].powerW).toBe(215);

    trainer.control!.setTargetPower(230);
    trainer.control!.setTargetPower(240);
    await wait(50);
    expect(ops()).toEqual([WAHOO_OP.UNLOCK, WAHOO_OP.ERG]);
    const erg = new ByteReader(Uint8Array.from(control.writes[1]));
    erg.uint8();
    expect(erg.uint16()).toBe(240);

    trainer.control!.setSimulation({
      windSpeedMs: 0,
      gradePercent: 6,
      crr: 0.004,
      windResistanceKgM: 0.25,
      massKg: 82,
    });
    await wait(50);
    expect(ops().slice(2)).toEqual([
      WAHOO_OP.SIM,
      WAHOO_OP.SIM_WIND_SPEED,
      WAHOO_OP.SIM_GRADE,
    ]);
    expect(control.writes[2]).toEqual([...wahooSim(82, 0.004, 0.25)]);
    expect(control.writes[4]).toEqual([...wahooGrade(6)]);
    trainer.stop();
  });

  it('maps the grade onto its 16 bits', () => {
    const value = (grade: number) => {
      const r = new ByteReader(wahooGrade(grade));
      r.uint8();
      return r.uint16();
    };
    expect(value(0)).toBe(32768);
    expect(value(10)).toBe(36045);
    expect(value(-10)).toBe(29491);
  });

  it('stays read-only Cycling Power without the Wahoo characteristic', async () => {
    const device = peripheral({
      [SERVICE.CYCLING_POWER]: [
        new FakeCharacteristic(CHARACTERISTIC.CYCLING_POWER_MEASUREMENT),
      ],
    });
    const trainer = await createDevice('trainer', device);
    expect(trainer.protocol).toBe('cycling-power');
    expect(trainer.control).toBeNull();
  });
});
