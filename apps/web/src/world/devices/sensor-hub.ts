import {
  type Clock,
  type Device,
  type Reading,
  type TrainerControl,
  createDevice,
} from './drivers';
import type { SensorRole, Transport } from './transport';

export type ConnectionStatus =
  'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';

export interface SensorSlot {
  status: ConnectionStatus;
  name: string | null;
  protocol: Device['protocol'] | null;
  error: string | null;
}

export interface LiveMetrics {
  powerW: number | null;
  cadenceRpm: number | null;
  heartRateBpm: number | null;
}

export interface HubSnapshot {
  slots: Record<SensorRole, SensorSlot>;
  metrics: LiveMetrics;
  /** The trainer's ERG and SIM, when it has them */
  control: TrainerControl | null;
}

/** A value older than this is gone: the sensor stopped sending */
const STALE_AFTER_S = 3;
const ROLES: SensorRole[] = ['trainer', 'power', 'cadence', 'heartRate'];

/**
 * Where each metric comes from, best first: a dedicated sensor wins over
 * the trainer's own estimate (a power meter is more accurate than a
 * trainer's, a strap than a trainer relaying one).
 */
const PRIORITY: Record<keyof LiveMetrics, SensorRole[]> = {
  powerW: ['power', 'trainer'],
  cadenceRpm: ['cadence', 'power', 'trainer'],
  heartRateBpm: ['heartRate', 'trainer'],
};

const idleSlot = (): SensorSlot => ({
  status: 'idle',
  name: null,
  protocol: null,
  error: null,
});

/**
 * Holds the connected sensors and merges their readings. React reads it
 * through useSyncExternalStore; the game loop reads `metrics()` every frame.
 */
export class SensorHub {
  private readonly devices = new Map<SensorRole, Device>();
  private readonly cleanups = new Map<SensorRole, (() => void)[]>();
  private readonly latest = new Map<
    SensorRole,
    { reading: Reading; at: Record<string, number> }
  >();
  private readonly listeners = new Set<() => void>();
  private snapshot: HubSnapshot;

  constructor(
    private transport: Transport,
    private readonly clock: Clock = () => performance.now() / 1000,
  ) {
    this.snapshot = {
      slots: Object.fromEntries(ROLES.map((r) => [r, idleSlot()])) as Record<
        SensorRole,
        SensorSlot
      >,
      metrics: { powerW: null, cadenceRpm: null, heartRateBpm: null },
      control: null,
    };
  }

  get transportKind() {
    return this.transport.kind;
  }

  setTransport(transport: Transport) {
    for (const role of ROLES) this.disconnect(role);
    this.transport = transport;
  }

  isAvailable() {
    return this.transport.isAvailable();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.snapshot;

  private publish(patch: Partial<HubSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }

  private setSlot(role: SensorRole, slot: Partial<SensorSlot>) {
    this.publish({
      slots: {
        ...this.snapshot.slots,
        [role]: { ...this.snapshot.slots[role], ...slot },
      },
    });
  }

  /** Asks the user for a device (must run in a click handler) and connects */
  async connect(role: SensorRole) {
    this.disconnect(role);
    this.setSlot(role, { status: 'connecting', error: null });
    try {
      const peripheral = await this.transport.request(role);
      const device = await createDevice(role, peripheral, this.clock);
      this.attach(role, device);
    } catch (error) {
      const name = error instanceof Error ? error.name : '';
      // The user closed the chooser: back to where it was, no error
      if (name === 'NotFoundError') this.setSlot(role, idleSlot());
      else
        this.setSlot(role, {
          status: 'error',
          error: error instanceof Error ? error.message : String(error),
        });
    }
  }

  private attach(role: SensorRole, device: Device) {
    this.devices.set(role, device);
    const offReading = device.onReading((reading) =>
      this.onReading(role, reading),
    );
    const offDisconnect = device.peripheral.onDisconnect(
      () => void this.reconnect(role, device),
    );
    this.cleanups.set(role, [offReading, offDisconnect, () => device.stop()]);
    this.setSlot(role, {
      status: 'connected',
      name: device.peripheral.name || null,
      protocol: device.protocol,
      error: null,
    });
    if (role === 'trainer') this.publish({ control: device.control });
  }

  /**
   * A dropped link (a trainer out of range, a strap taken off) comes back
   * without the chooser: Web Bluetooth keeps the permission for the page.
   */
  private async reconnect(role: SensorRole, device: Device) {
    if (this.devices.get(role) !== device) return;
    this.cleanups.get(role)?.forEach((cleanup) => cleanup());
    this.cleanups.delete(role);
    this.latest.delete(role);
    if (role === 'trainer') this.publish({ control: null });
    this.setSlot(role, { status: 'reconnecting' });
    for (const delay of [500, 1000, 2000, 4000, 8000]) {
      await new Promise((resolve) => setTimeout(resolve, delay));
      if (this.devices.get(role) !== device) return;
      try {
        await device.peripheral.reconnect();
        const fresh = await createDevice(role, device.peripheral, this.clock);
        this.attach(role, fresh);
        return;
      } catch {
        // next attempt
      }
    }
    this.devices.delete(role);
    this.setSlot(role, { status: 'error', error: 'disconnected' });
  }

  disconnect(role: SensorRole) {
    const device = this.devices.get(role);
    this.devices.delete(role);
    this.cleanups.get(role)?.forEach((cleanup) => cleanup());
    this.cleanups.delete(role);
    this.latest.delete(role);
    device?.peripheral.disconnect();
    if (role === 'trainer' && this.snapshot.control)
      this.publish({ control: null });
    if (this.snapshot.slots[role].status !== 'idle')
      this.setSlot(role, idleSlot());
  }

  private onReading(role: SensorRole, reading: Reading) {
    const now = this.clock();
    const entry = this.latest.get(role) ?? { reading: {}, at: {} };
    for (const [key, value] of Object.entries(reading)) {
      if (value === undefined) continue;
      (entry.reading as Record<string, number>)[key] = value;
      entry.at[key] = now;
    }
    this.latest.set(role, entry);
    const metrics = this.metrics();
    const previous = this.snapshot.metrics;
    if (
      metrics.powerW !== previous.powerW ||
      metrics.cadenceRpm !== previous.cadenceRpm ||
      metrics.heartRateBpm !== previous.heartRateBpm
    )
      this.publish({ metrics });
  }

  /** The best fresh value of each metric, from the priority above */
  metrics(): LiveMetrics {
    const now = this.clock();
    const pick = (metric: keyof LiveMetrics) => {
      const key = metric as keyof Reading;
      for (const role of PRIORITY[metric]) {
        const entry = this.latest.get(role);
        const value = entry?.reading[key];
        if (value !== undefined && now - (entry!.at[key] ?? 0) <= STALE_AFTER_S)
          return value;
      }
      return null;
    };
    return {
      powerW: pick('powerW'),
      cadenceRpm: pick('cadenceRpm'),
      heartRateBpm: pick('heartRateBpm'),
    };
  }
}
