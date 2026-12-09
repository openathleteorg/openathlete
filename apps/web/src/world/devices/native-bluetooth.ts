import type { BleClientInterface } from '@capacitor-community/bluetooth-le';

import { type DeviceChooser, type FoundDevice } from './chooser';
import { ALL_OPTIONAL_SERVICES, PROPRIETARY, SERVICE } from './gatt';
import type {
  Characteristic,
  Peripheral,
  SensorRole,
  Transport,
} from './transport';

/** What World needs of the Capacitor plugin: a fake implements it in tests */
export type BleApi = Pick<
  BleClientInterface,
  | 'initialize'
  | 'isEnabled'
  | 'startEnabledNotifications'
  | 'stopEnabledNotifications'
  | 'requestLEScan'
  | 'stopLEScan'
  | 'connect'
  | 'disconnect'
  | 'getServices'
  | 'read'
  | 'write'
  | 'startNotifications'
  | 'stopNotifications'
>;

/** The services a device must advertise to be listed for a role */
export const ROLE_SERVICES: Record<SensorRole, string[]> = {
  trainer: [
    SERVICE.FITNESS_MACHINE,
    SERVICE.CYCLING_POWER,
    PROPRIETARY.TACX_FEC,
  ],
  power: [SERVICE.CYCLING_POWER],
  cadence: [SERVICE.CYCLING_SPEED_CADENCE, SERVICE.CYCLING_POWER],
  heartRate: [SERVICE.HEART_RATE],
};

/** What a device is, from the services it advertises */
export function kindsOf(uuids: string[]): SensorRole[] {
  const has = (uuid: string) => uuids.includes(uuid);
  const kinds: SensorRole[] = [];
  if (has(SERVICE.FITNESS_MACHINE) || has(PROPRIETARY.TACX_FEC))
    kinds.push('trainer');
  if (has(SERVICE.CYCLING_POWER)) kinds.push('power');
  if (has(SERVICE.CYCLING_SPEED_CADENCE)) kinds.push('cadence');
  if (has(SERVICE.HEART_RATE)) kinds.push('heartRate');
  return kinds;
}

/** The plugin's errors as text: the hub shows them */
const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

const view = (value: Uint8Array) =>
  new DataView(value.buffer, value.byteOffset, value.byteLength);

class NativeCharacteristic implements Characteristic {
  constructor(
    private readonly ble: BleApi,
    private readonly deviceId: string,
    private readonly service: string,
    readonly uuid: string,
  ) {}

  read() {
    return this.ble.read(this.deviceId, this.service, this.uuid);
  }

  write(value: Uint8Array) {
    // With response: the control points answer through an indication
    return this.ble.write(this.deviceId, this.service, this.uuid, view(value));
  }

  async subscribe(listener: (value: DataView) => void) {
    await this.ble.startNotifications(
      this.deviceId,
      this.service,
      this.uuid,
      listener,
    );
    return () => {
      this.ble
        .stopNotifications(this.deviceId, this.service, this.uuid)
        .catch(() => undefined);
    };
  }
}

class NativePeripheral implements Peripheral {
  /** Each service with its characteristics, from the last connection */
  private services = new Map<string, Set<string>>();
  private readonly dropListeners = new Set<() => void>();
  /** Set when World hangs up itself: no reconnecting then */
  private closing = false;

  constructor(
    private readonly ble: BleApi,
    readonly id: string,
    readonly name: string,
  ) {}

  async connect() {
    this.closing = false;
    await this.ble.connect(
      this.id,
      () => {
        if (this.closing) return;
        for (const listener of this.dropListeners) listener();
      },
      {
        // iOS discovers every service before connecting resolves: only ours
        services: ALL_OPTIONAL_SERVICES as string[],
        skipDescriptorDiscovery: true,
      },
    );
    const services = await this.ble.getServices(this.id);
    this.services = new Map(
      services.map((s) => [
        s.uuid.toLowerCase(),
        new Set(s.characteristics.map((c) => c.uuid.toLowerCase())),
      ]),
    );
  }

  async hasService(uuid: string) {
    return this.services.has(uuid);
  }

  async characteristic(service: string, uuid: string) {
    if (!this.services.get(service)?.has(uuid)) return null;
    return new NativeCharacteristic(this.ble, this.id, service, uuid);
  }

  onDisconnect(listener: () => void) {
    this.dropListeners.add(listener);
    return () => {
      this.dropListeners.delete(listener);
    };
  }

  reconnect() {
    return this.connect();
  }

  disconnect() {
    this.closing = true;
    this.ble.disconnect(this.id).catch(() => undefined);
  }
}

/**
 * Bluetooth in the iOS and Android apps, through the Capacitor plugin:
 * their web views have no Web Bluetooth. The drivers above it are the same
 * as in the browser, byte for byte. Choosing a device goes through World's
 * own chooser, which this fills while it scans.
 */
export class NativeBluetoothTransport implements Transport {
  readonly kind = 'native' as const;
  private ready: Promise<void> | null = null;

  constructor(
    private readonly ble: BleApi,
    private readonly chooser: DeviceChooser,
  ) {}

  private initialize() {
    this.ready ??= this.ble
      .initialize({ androidNeverForLocation: true })
      .catch((error: unknown) => {
        this.ready = null;
        throw error;
      });
    return this.ready;
  }

  /**
   * The phone has Bluetooth: true even when it is off or refused, as the
   * chooser says what to do then. Only a phone without it says no.
   */
  async isAvailable() {
    try {
      await this.initialize();
      return true;
    } catch (error) {
      return !/unsupported/i.test(message(error));
    }
  }

  async request(role: SensorRole): Promise<Peripheral> {
    // Asked first: iOS shows its permission prompt here, the first time
    let refused = false;
    try {
      await this.initialize();
    } catch (error) {
      if (/unsupported/i.test(message(error))) throw new Error('unsupported');
      refused = /denied/i.test(message(error));
    }
    const session = this.chooser.open(role, refused ? 'denied' : 'scanning');
    let scanning = false;
    const scan = async () => {
      if (scanning) return;
      scanning = true;
      await this.ble.requestLEScan(
        { services: ROLE_SERVICES[role], allowDuplicates: true },
        (result) => {
          const found: FoundDevice = {
            id: result.device.deviceId,
            name: result.localName || result.device.name || '',
            rssi: result.rssi ?? null,
            kinds: kindsOf((result.uuids ?? []).map((u) => u.toLowerCase())),
          };
          session.found(found);
        },
      );
    };
    const stop = () => {
      if (!scanning) return;
      scanning = false;
      this.ble.stopLEScan().catch(() => undefined);
    };

    try {
      // Bluetooth turned on or off with the chooser open
      await this.ble
        .startEnabledNotifications((enabled) => {
          session.setPhase(enabled ? 'scanning' : 'off');
          if (enabled) void scan().catch(() => session.setPhase('off'));
          else stop();
        })
        .catch(() => undefined);
      if (this.ready && (await this.ble.isEnabled().catch(() => false)))
        await scan().catch(() => session.setPhase('off'));
      else if (this.ready) session.setPhase('off');

      const id = await session.picked;
      stop();
      const name =
        this.chooser.getSnapshot()?.devices.find((d) => d.id === id)?.name ??
        '';
      const peripheral = new NativePeripheral(this.ble, id, name);
      await peripheral.connect();
      return peripheral;
    } finally {
      stop();
      this.ble.stopEnabledNotifications().catch(() => undefined);
      session.close();
    }
  }
}
