/**
 * What the device drivers need from Bluetooth, and nothing more. Web
 * Bluetooth implements it in the browser; the virtual devices of the dev
 * mode and the tests implement it in memory, with the same bytes, so every
 * driver runs the same code whether a trainer is there or not. The
 * Capacitor plugin implements it in the iOS and Android apps.
 */

export interface Characteristic {
  readonly uuid: string;
  read(): Promise<DataView>;
  write(value: Uint8Array): Promise<void>;
  /** Notifications or indications; resolves to the unsubscribe function */
  subscribe(listener: (value: DataView) => void): Promise<() => void>;
}

export interface Peripheral {
  readonly id: string;
  readonly name: string;
  hasService(service: string): Promise<boolean>;
  characteristic(
    service: string,
    characteristic: string,
  ): Promise<Characteristic | null>;
  /** Called when the link drops; resolves to the unsubscribe function */
  onDisconnect(listener: () => void): () => void;
  /** Reconnects a dropped link without asking the user to choose again */
  reconnect(): Promise<void>;
  disconnect(): void;
}

export type SensorRole = 'trainer' | 'power' | 'cadence' | 'heartRate';

export interface Transport {
  readonly kind: 'web-bluetooth' | 'native' | 'virtual';
  isAvailable(): Promise<boolean>;
  /** Lets the user pick a device for that role (the browser's chooser, or World's) */
  request(role: SensorRole): Promise<Peripheral>;
}
