import type { BleService, ScanResult } from '@capacitor-community/bluetooth-le';
import { describe, expect, it } from 'vitest';

import { DeviceChooser } from './chooser';
import { CHARACTERISTIC, PROPRIETARY, SERVICE } from './gatt';
import { type BleApi, NativeBluetoothTransport } from './native-bluetooth';
import { SensorHub } from './sensor-hub';
import type { Peripheral } from './transport';
import { VirtualTrainer } from './virtual';

const flush = async (times = 5) => {
  for (let i = 0; i < times; i++)
    await new Promise((resolve) => setTimeout(resolve, 0));
};

const SERVICES = [...Object.values(SERVICE), PROPRIETARY.TACX_FEC];
const CHARACTERISTICS = Object.values(CHARACTERISTIC);

/**
 * The Capacitor plugin as the phone would answer it, over the virtual
 * trainer's GATT: the native transport runs the real FTMS driver above it.
 */
class FakeBle implements BleApi {
  enabled = true;
  initError: string | null = null;
  scanning: { services: string[] } | null = null;
  connects = 0;
  private onScan: ((result: ScanResult) => void) | null = null;
  private onEnabled: ((value: boolean) => void) | null = null;
  private drops = new Map<string, (id: string) => void>();
  private readonly unsubscribes = new Map<string, () => void>();

  constructor(private readonly devices: Record<string, Peripheral>) {}

  private device(id: string) {
    const device = this.devices[id];
    if (!device) throw new Error('Device not found');
    return device;
  }

  async initialize() {
    if (this.initError) throw new Error(this.initError);
  }
  async isEnabled() {
    return this.enabled;
  }
  async startEnabledNotifications(callback: (value: boolean) => void) {
    this.onEnabled = callback;
  }
  async stopEnabledNotifications() {
    this.onEnabled = null;
  }
  async requestLEScan(
    options: { services?: string[] },
    callback: (result: ScanResult) => void,
  ) {
    this.scanning = { services: options.services ?? [] };
    this.onScan = callback;
  }
  async stopLEScan() {
    this.scanning = null;
    this.onScan = null;
  }
  async connect(id: string, onDisconnect?: (id: string) => void) {
    this.device(id);
    this.connects++;
    if (onDisconnect) this.drops.set(id, onDisconnect);
  }
  async disconnect(id: string) {
    this.drops.delete(id);
  }
  async getServices(id: string): Promise<BleService[]> {
    const device = this.device(id);
    const services: BleService[] = [];
    for (const uuid of SERVICES) {
      if (!(await device.hasService(uuid))) continue;
      const characteristics = [];
      for (const c of CHARACTERISTICS)
        if (await device.characteristic(uuid, c))
          characteristics.push({
            uuid: c.toUpperCase(),
            properties: {},
            descriptors: [],
          } as unknown as BleService['characteristics'][number]);
      services.push({ uuid: uuid.toUpperCase(), characteristics });
    }
    return services;
  }
  async read(id: string, service: string, characteristic: string) {
    return (await this.device(id).characteristic(
      service,
      characteristic,
    ))!.read();
  }
  async write(id: string, service: string, c: string, value: DataView) {
    const bytes = new Uint8Array(
      value.buffer,
      value.byteOffset,
      value.byteLength,
    );
    await (await this.device(id).characteristic(service, c))!.write(bytes);
  }
  async startNotifications(
    id: string,
    service: string,
    c: string,
    callback: (value: DataView) => void,
  ) {
    const off = await (await this.device(id).characteristic(
      service,
      c,
    ))!.subscribe(callback);
    this.unsubscribes.set(`${id}/${c}`, off);
  }
  async stopNotifications(id: string, _service: string, c: string) {
    this.unsubscribes.get(`${id}/${c}`)?.();
  }

  // What the phone hears and does
  advertise(id: string, name: string, rssi: number, uuids: string[]) {
    this.onScan?.({
      device: { deviceId: id, name },
      localName: name,
      rssi,
      uuids,
    });
  }
  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    this.onEnabled?.(enabled);
  }
  drop(id: string) {
    this.drops.get(id)?.(id);
  }
}

function setup() {
  let now = 0;
  const trainer = new VirtualTrainer();
  const ble = new FakeBle({
    kickr: trainer.trainer,
    strap: trainer.heartRateMonitor,
  });
  const chooser = new DeviceChooser(() => now * 1000);
  const hub = new SensorHub(
    new NativeBluetoothTransport(ble, chooser),
    () => now,
  );
  const advance = async (seconds: number) => {
    for (let t = 0; t < seconds; t += 0.25) {
      now += 0.25;
      trainer.tick(0.25);
      await flush(1);
    }
  };
  return { trainer, ble, chooser, hub, advance, at: (s: number) => (now = s) };
}

describe('NativeBluetoothTransport', () => {
  it('lists what it hears for the role, then rides the trainer picked', async () => {
    const { trainer, ble, chooser, hub, advance } = setup();
    const connecting = hub.connect('trainer');
    await flush();
    expect(chooser.getSnapshot()).toMatchObject({
      role: 'trainer',
      phase: 'scanning',
      devices: [],
    });
    // Scans only for what a trainer advertises
    expect(ble.scanning?.services).toContain(SERVICE.FITNESS_MACHINE);
    expect(ble.scanning?.services).not.toContain(SERVICE.HEART_RATE);

    ble.advertise('far', 'Neighbour KICKR', -92, [SERVICE.FITNESS_MACHINE]);
    ble.advertise('kickr', 'KICKR CORE 1A2B', -58, [
      SERVICE.FITNESS_MACHINE.toUpperCase(),
      SERVICE.CYCLING_POWER,
    ]);
    const listed = chooser.getSnapshot()!.devices;
    expect(listed.map((d) => d.id)).toEqual(['kickr', 'far']);
    expect(listed[0]).toMatchObject({
      name: 'KICKR CORE 1A2B',
      kinds: ['trainer', 'power'],
    });

    chooser.pick('kickr');
    await connecting;
    expect(chooser.getSnapshot()).toBeNull();
    expect(ble.scanning).toBeNull();
    expect(hub.getSnapshot().slots.trainer).toMatchObject({
      status: 'connected',
      name: 'KICKR CORE 1A2B',
      protocol: 'ftms',
    });

    // ERG through the plugin's writes, power back through its notifications
    trainer.state.cadenceRpm = 90;
    hub.getSnapshot().control!.setTargetPower(240);
    await advance(4);
    expect(trainer.state.targetPowerW).toBe(240);
    expect(hub.metrics().powerW).toBe(240);
    expect(hub.metrics().cadenceRpm).toBe(90);
  });

  it('goes back to idle, scan stopped, when the chooser is closed', async () => {
    const { ble, chooser, hub } = setup();
    const connecting = hub.connect('heartRate');
    await flush();
    expect(ble.scanning?.services).toEqual([SERVICE.HEART_RATE]);
    chooser.cancel();
    await connecting;
    expect(ble.scanning).toBeNull();
    expect(hub.getSnapshot().slots.heartRate.status).toBe('idle');
    expect(hub.getSnapshot().slots.heartRate.error).toBeNull();
  });

  it('says Bluetooth is off, and starts scanning once it is turned on', async () => {
    const { ble, chooser, hub } = setup();
    ble.enabled = false;
    const connecting = hub.connect('heartRate');
    await flush();
    expect(chooser.getSnapshot()?.phase).toBe('off');
    expect(ble.scanning).toBeNull();
    ble.setEnabled(true);
    await flush();
    expect(chooser.getSnapshot()?.phase).toBe('scanning');
    expect(ble.scanning).not.toBeNull();
    ble.advertise('strap', 'HRM-Pro', -60, [SERVICE.HEART_RATE]);
    chooser.pick('strap');
    await connecting;
    expect(hub.getSnapshot().slots.heartRate.status).toBe('connected');
  });

  it('says when the app was refused Bluetooth', async () => {
    const { ble, chooser, hub } = setup();
    ble.initError = 'BLE permission denied';
    const connecting = hub.connect('trainer');
    await flush();
    expect(chooser.getSnapshot()?.phase).toBe('denied');
    chooser.cancel();
    await connecting;
    expect(hub.getSnapshot().slots.trainer.status).toBe('idle');
  });

  it('fails without a chooser on a phone without Bluetooth LE', async () => {
    const { ble, chooser, hub } = setup();
    ble.initError = 'BLE unsupported';
    await hub.connect('trainer');
    expect(chooser.getSnapshot()).toBeNull();
    expect(hub.getSnapshot().slots.trainer).toMatchObject({
      status: 'error',
      error: 'unsupported',
    });
  });

  it('is available on a phone with Bluetooth, off or refused alike', async () => {
    const { ble } = setup();
    const transport = new NativeBluetoothTransport(ble, new DeviceChooser());
    ble.initError = 'BLE permission denied';
    expect(await transport.isAvailable()).toBe(true);
    ble.initError = 'BLE unsupported';
    expect(await transport.isAvailable()).toBe(false);
  });

  it('reconnects a dropped trainer without the chooser', async () => {
    const { ble, chooser, hub, trainer, advance } = setup();
    const connecting = hub.connect('trainer');
    await flush();
    ble.advertise('kickr', 'KICKR', -60, [SERVICE.FITNESS_MACHINE]);
    chooser.pick('kickr');
    await connecting;
    expect(ble.connects).toBe(1);

    ble.drop('kickr');
    expect(hub.getSnapshot().slots.trainer.status).toBe('reconnecting');
    await new Promise((resolve) => setTimeout(resolve, 600));
    await flush();
    expect(chooser.getSnapshot()).toBeNull();
    expect(ble.connects).toBe(2);
    expect(hub.getSnapshot().slots.trainer.status).toBe('connected');
    trainer.state.powerW = 180;
    trainer.state.cadenceRpm = 85;
    await advance(3);
    expect(hub.metrics().powerW).toBe(180);
  });

  it('does not reconnect a sensor the rider disconnected', async () => {
    const { ble, chooser, hub } = setup();
    const connecting = hub.connect('heartRate');
    await flush();
    ble.advertise('strap', 'HRM', -60, [SERVICE.HEART_RATE]);
    chooser.pick('strap');
    await connecting;
    hub.disconnect('heartRate');
    ble.drop('strap');
    await flush();
    expect(hub.getSnapshot().slots.heartRate.status).toBe('idle');
    expect(ble.connects).toBe(1);
  });
});

describe('DeviceChooser', () => {
  it('keeps a device in its place within a few dB, and forgets the silent', () => {
    let now = 0;
    const chooser = new DeviceChooser(() => now);
    const session = chooser.open('trainer');
    const device = (id: string, rssi: number) => ({
      id,
      name: id,
      rssi,
      kinds: ['trainer' as const],
    });
    session.found(device('a', -70));
    session.found(device('b', -66));
    // Within a few dB: the first heard stays first
    expect(chooser.getSnapshot()!.devices.map((d) => d.id)).toEqual(['a', 'b']);
    session.found(device('b', -52));
    expect(chooser.getSnapshot()!.devices.map((d) => d.id)).toEqual(['b', 'a']);
    now = 9000;
    session.found(device('b', -52));
    expect(chooser.getSnapshot()!.devices.map((d) => d.id)).toEqual(['b']);
  });

  it('gives way to a new choice and rejects the old one', async () => {
    const chooser = new DeviceChooser();
    const first = chooser.open('trainer');
    const second = chooser.open('heartRate');
    await expect(first.picked).rejects.toMatchObject({ name: 'NotFoundError' });
    first.found({ id: 'x', name: 'x', rssi: -50, kinds: [] });
    expect(chooser.getSnapshot()).toMatchObject({
      role: 'heartRate',
      devices: [],
    });
    chooser.pick('y');
    await expect(second.picked).resolves.toBe('y');
  });
});
