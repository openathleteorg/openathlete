import type { SensorRole } from './transport';

/** A device heard while scanning, as the chooser lists it */
export interface FoundDevice {
  id: string;
  name: string;
  /** dBm, the latest heard; null when the system gives none */
  rssi: number | null;
  /** What its advertised services say it is, best guess first */
  kinds: SensorRole[];
}

/**
 * - `scanning`: listening, the list filling;
 * - `off`: Bluetooth is turned off on the phone;
 * - `denied`: the app was refused Bluetooth in the system settings;
 * - `connecting`: one was picked, the link is being made.
 */
export type ChooserPhase = 'scanning' | 'off' | 'denied' | 'connecting';

export interface ChooserState {
  role: SensorRole;
  phase: ChooserPhase;
  devices: FoundDevice[];
  /** The one picked, while it connects */
  picked: string | null;
}

/** The rider closed the chooser: as Web Bluetooth names it */
export class ChooserCancelled extends Error {
  override readonly name = 'NotFoundError';
  constructor() {
    super('Device chooser closed');
  }
}

/** How long a device stays listed after it was last heard, ms */
const FORGET_AFTER_MS = 8000;

/** A device passes one above it only by this much, dB */
const CLEARLY_STRONGER_DB = 6;

/** What the transport holds while the rider chooses */
export interface ChooserSession {
  /** Resolves to the id picked; rejects with ChooserCancelled */
  picked: Promise<string>;
  found(device: FoundDevice): void;
  setPhase(phase: ChooserPhase): void;
  /** Closes the sheet, once the device is connected or failed */
  close(): void;
}

/**
 * The device chooser of the native apps. Web Bluetooth has the browser's;
 * the iOS and Android apps scan themselves and show World's own sheet,
 * which reads this store. One choice at a time, as in a browser.
 */
export class DeviceChooser {
  private state: ChooserState | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly heard = new Map<string, number>();
  private settle: {
    resolve: (id: string) => void;
    reject: (error: Error) => void;
  } | null = null;

  constructor(private readonly now: () => number = () => Date.now()) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.state;

  private publish(state: ChooserState | null) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  open(role: SensorRole, phase: ChooserPhase = 'scanning'): ChooserSession {
    // A chooser still open for another role gives way
    this.cancel();
    this.heard.clear();
    const picked = new Promise<string>((resolve, reject) => {
      this.settle = { resolve, reject };
    });
    this.publish({ role, phase, devices: [], picked: null });
    const live = () => this.state?.role === role;
    return {
      picked,
      found: (device) => {
        if (!live() || !this.state) return;
        this.heard.set(device.id, this.now());
        const devices = this.state.devices.filter((d) => d.id !== device.id);
        devices.push(device);
        this.publish({ ...this.state, devices: this.sorted(devices) });
      },
      setPhase: (next) => {
        if (live() && this.state) this.publish({ ...this.state, phase: next });
      },
      close: () => {
        if (live()) {
          this.settle = null;
          this.publish(null);
        }
      },
    };
  }

  /**
   * Strongest first, but a device keeps its place unless another is
   * clearly stronger: a list reshuffling under the finger picks the wrong
   * trainer. The ones not heard for a while are gone.
   */
  private sorted(devices: FoundDevice[]) {
    const now = this.now();
    const order = this.state?.devices.map((d) => d.id) ?? [];
    const place = (d: FoundDevice) => {
      const i = order.indexOf(d.id);
      return i < 0 ? Infinity : i;
    };
    const list = devices
      .filter((d) => now - (this.heard.get(d.id) ?? now) <= FORGET_AFTER_MS)
      .sort((a, b) => place(a) - place(b));
    const strength = (d: FoundDevice) => d.rssi ?? -999;
    for (let swapped = true; swapped;) {
      swapped = false;
      for (let i = 0; i + 1 < list.length; i++)
        if (strength(list[i + 1]) - strength(list[i]) > CLEARLY_STRONGER_DB) {
          [list[i], list[i + 1]] = [list[i + 1], list[i]];
          swapped = true;
        }
    }
    return list;
  }

  pick(id: string) {
    if (!this.state || !this.settle) return;
    const settle = this.settle;
    this.settle = null;
    this.publish({ ...this.state, phase: 'connecting', picked: id });
    settle.resolve(id);
  }

  cancel() {
    const settle = this.settle;
    this.settle = null;
    if (this.state) this.publish(null);
    settle?.reject(new ChooserCancelled());
  }
}
