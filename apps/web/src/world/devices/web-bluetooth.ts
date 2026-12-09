import { ALL_OPTIONAL_SERVICES, PROPRIETARY, SERVICE } from './gatt';
import type {
  Characteristic,
  Peripheral,
  SensorRole,
  Transport,
} from './transport';

/** The services a device must advertise to be listed for a role */
const ROLE_FILTERS: Record<SensorRole, BluetoothLEScanFilter[]> = {
  trainer: [
    { services: [SERVICE.FITNESS_MACHINE] },
    { services: [SERVICE.CYCLING_POWER] },
    { services: [PROPRIETARY.TACX_FEC] },
  ],
  power: [{ services: [SERVICE.CYCLING_POWER] }],
  cadence: [
    { services: [SERVICE.CYCLING_SPEED_CADENCE] },
    { services: [SERVICE.CYCLING_POWER] },
  ],
  heartRate: [{ services: [SERVICE.HEART_RATE] }],
};

class WebBluetoothCharacteristic implements Characteristic {
  constructor(private readonly inner: BluetoothRemoteGATTCharacteristic) {}

  get uuid() {
    return this.inner.uuid;
  }

  read() {
    return this.inner.readValue();
  }

  async write(value: Uint8Array) {
    // With response: the control points answer through an indication
    await this.inner.writeValueWithResponse(value as BufferSource);
  }

  async subscribe(listener: (value: DataView) => void) {
    const handler = (event: Event) => {
      const value = (event.target as BluetoothRemoteGATTCharacteristic).value;
      if (value) listener(value);
    };
    this.inner.addEventListener('characteristicvaluechanged', handler);
    await this.inner.startNotifications();
    return () => {
      this.inner.removeEventListener('characteristicvaluechanged', handler);
      this.inner.stopNotifications().catch(() => undefined);
    };
  }
}

class WebBluetoothPeripheral implements Peripheral {
  private server: BluetoothRemoteGATTServer | null = null;
  private readonly services = new Map<
    string,
    BluetoothRemoteGATTService | null
  >();

  constructor(private readonly device: BluetoothDevice) {}

  get id() {
    return this.device.id;
  }

  get name() {
    return this.device.name ?? '';
  }

  async connect() {
    if (!this.device.gatt) throw new Error('No GATT server');
    this.services.clear();
    this.server = await this.device.gatt.connect();
  }

  private async service(uuid: string) {
    if (!this.server?.connected) throw new Error('Not connected');
    if (!this.services.has(uuid)) {
      const service = await this.server
        .getPrimaryService(uuid)
        .catch(() => null);
      this.services.set(uuid, service);
    }
    return this.services.get(uuid) ?? null;
  }

  async hasService(uuid: string) {
    return (await this.service(uuid)) !== null;
  }

  async characteristic(serviceUuid: string, uuid: string) {
    const service = await this.service(serviceUuid);
    const inner = await service?.getCharacteristic(uuid).catch(() => null);
    return inner ? new WebBluetoothCharacteristic(inner) : null;
  }

  onDisconnect(listener: () => void) {
    this.device.addEventListener('gattserverdisconnected', listener);
    return () =>
      this.device.removeEventListener('gattserverdisconnected', listener);
  }

  reconnect() {
    return this.connect();
  }

  disconnect() {
    this.device.gatt?.disconnect();
  }
}

export class WebBluetoothTransport implements Transport {
  readonly kind = 'web-bluetooth' as const;

  async isAvailable() {
    if (typeof navigator === 'undefined' || !navigator.bluetooth) return false;
    return navigator.bluetooth.getAvailability().catch(() => false);
  }

  async request(role: SensorRole): Promise<Peripheral> {
    const device = await navigator.bluetooth.requestDevice({
      filters: ROLE_FILTERS[role],
      optionalServices: [...ALL_OPTIONAL_SERVICES, PROPRIETARY.TACX_FEC],
    });
    const peripheral = new WebBluetoothPeripheral(device);
    await peripheral.connect();
    return peripheral;
  }
}
