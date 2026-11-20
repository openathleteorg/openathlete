import { simulatedForce } from '../ride/gears';
import { ByteReader, ByteWriter } from './bytes';
import { CHARACTERISTIC, SERVICE } from './gatt';
import { FTMS_OP, FTMS_RESULT } from './parsers/ftms';
import type {
  Characteristic,
  Peripheral,
  SensorRole,
  Transport,
} from './transport';

/**
 * Devices in memory that speak the real protocols byte for byte: the dev
 * mode rides with them, and the tests drive the drivers through them. A bug
 * in a parser or in the control point shows here as on a real trainer.
 */

class VirtualCharacteristic implements Characteristic {
  private readonly listeners = new Set<(value: DataView) => void>();

  constructor(
    readonly uuid: string,
    private value: Uint8Array = new Uint8Array(),
    private readonly onWrite?: (value: Uint8Array) => void,
  ) {}

  async read() {
    return new DataView(this.value.slice().buffer);
  }

  async write(value: Uint8Array) {
    this.onWrite?.(value);
  }

  async subscribe(listener: (value: DataView) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  notify(value: Uint8Array) {
    this.value = value;
    // Asynchronous, as a radio would be
    queueMicrotask(() => {
      for (const listener of this.listeners)
        listener(new DataView(value.slice().buffer));
    });
  }
}

class VirtualPeripheral implements Peripheral {
  private readonly disconnectListeners = new Set<() => void>();

  constructor(
    readonly id: string,
    readonly name: string,
    private readonly gatt: Map<string, Map<string, VirtualCharacteristic>>,
  ) {}

  async hasService(service: string) {
    return this.gatt.has(service);
  }

  async characteristic(service: string, uuid: string) {
    return this.gatt.get(service)?.get(uuid) ?? null;
  }

  onDisconnect(listener: () => void) {
    this.disconnectListeners.add(listener);
    return () => {
      this.disconnectListeners.delete(listener);
    };
  }

  async reconnect() {}

  disconnect() {
    for (const listener of this.disconnectListeners) listener();
  }
}

export interface VirtualTrainerState {
  /** What the legs put out, when no target holds them */
  powerW: number;
  cadenceRpm: number;
  heartRateBpm: number;
  /** ERG target set through the control point, or null */
  targetPowerW: number | null;
  /** Grade the last SIM command asked for, % */
  gradePercent: number;
  /** The last SIM command's rolling and air resistance, null before one */
  sim: { crr: number; windResistanceKgM: number } | null;
  /** Every control point command received, for the tests */
  commands: number[];
}

/**
 * A smart trainer with FTMS and a heart rate monitor. In ERG it brings the
 * power to the target over about a second, as flywheel trainers do.
 */
export class VirtualTrainer {
  readonly state: VirtualTrainerState = {
    powerW: 150,
    cadenceRpm: 90,
    heartRateBpm: 120,
    targetPowerW: null,
    gradePercent: 0,
    sim: null,
    commands: [],
  };
  private readonly bikeData = new VirtualCharacteristic(
    CHARACTERISTIC.FTMS_INDOOR_BIKE_DATA,
  );
  private readonly controlPoint: VirtualCharacteristic;
  private readonly heartRate = new VirtualCharacteristic(
    CHARACTERISTIC.HEART_RATE_MEASUREMENT,
  );
  private appliedPowerW = 150;
  readonly trainer: VirtualPeripheral;
  readonly heartRateMonitor: VirtualPeripheral;

  constructor() {
    this.controlPoint = new VirtualCharacteristic(
      CHARACTERISTIC.FTMS_CONTROL_POINT,
      undefined,
      (value) => this.onCommand(value),
    );
    const features = new ByteWriter()
      // Machine features: cadence (1), heart rate (10), power (14)
      .uint16((1 << 1) | (1 << 10) | (1 << 14))
      .uint16(0)
      // Target settings: resistance (2), power (3), simulation (13)
      .uint16((1 << 2) | (1 << 3) | (1 << 13))
      .uint16(0)
      .build();
    const powerRange = new ByteWriter()
      .sint16(0)
      .sint16(2000)
      .uint16(1)
      .build();
    this.trainer = new VirtualPeripheral(
      'virtual-trainer',
      'OpenAthlete Virtual Trainer',
      new Map([
        [
          SERVICE.FITNESS_MACHINE,
          new Map([
            [
              CHARACTERISTIC.FTMS_FEATURE,
              new VirtualCharacteristic(CHARACTERISTIC.FTMS_FEATURE, features),
            ],
            [
              CHARACTERISTIC.FTMS_SUPPORTED_POWER_RANGE,
              new VirtualCharacteristic(
                CHARACTERISTIC.FTMS_SUPPORTED_POWER_RANGE,
                powerRange,
              ),
            ],
            [CHARACTERISTIC.FTMS_INDOOR_BIKE_DATA, this.bikeData],
            [CHARACTERISTIC.FTMS_CONTROL_POINT, this.controlPoint],
          ]),
        ],
      ]),
    );
    this.heartRateMonitor = new VirtualPeripheral(
      'virtual-hrm',
      'OpenAthlete Virtual HRM',
      new Map([
        [
          SERVICE.HEART_RATE,
          new Map([[CHARACTERISTIC.HEART_RATE_MEASUREMENT, this.heartRate]]),
        ],
      ]),
    );
  }

  private onCommand(value: Uint8Array) {
    const reader = new ByteReader(value);
    const op = reader.uint8();
    this.state.commands.push(op);
    let result: number = FTMS_RESULT.SUCCESS;
    if (op === FTMS_OP.SET_TARGET_POWER) {
      this.state.targetPowerW = reader.sint16();
    } else if (op === FTMS_OP.SET_INDOOR_BIKE_SIMULATION) {
      reader.sint16(); // wind
      this.state.gradePercent = reader.sint16() / 100;
      this.state.sim = {
        crr: reader.uint8() / 10000,
        windResistanceKgM: reader.uint8() / 100,
      };
      this.state.targetPowerW = null;
    } else if (
      op !== FTMS_OP.REQUEST_CONTROL &&
      op !== FTMS_OP.START_OR_RESUME &&
      op !== FTMS_OP.RESET
    ) {
      result = FTMS_RESULT.NOT_SUPPORTED;
    }
    this.controlPoint.notify(
      new ByteWriter().uint8(FTMS_OP.RESPONSE).uint8(op).uint8(result).build(),
    );
  }

  /**
   * In simulation, the legs keep their cadence and push against what the
   * trainer resists: `powerW` is their effort on the flat in the neutral
   * gear, a climb or a bigger gear asks for more, as on a real trainer
   */
  private legs() {
    const { sim } = this.state;
    if (!sim) return this.state.powerW;
    // The flywheel at the cadence through a 50 × 15 on a 2.1 m wheel
    const speed = (this.state.cadenceRpm / 60) * (50 / 15) * 2.1;
    const flat = simulatedForce(
      { windSpeedMs: 0, gradePercent: 0, crr: 0.004, windResistanceKgM: 0.19 },
      speed,
    );
    const now = simulatedForce(
      { windSpeedMs: 0, gradePercent: this.state.gradePercent, ...sim },
      speed,
    );
    return this.state.powerW * Math.min(4, Math.max(0.2, now / flat));
  }

  /** Advances the trainer and sends what it measures, as at 4 Hz on a real one */
  tick(dtS: number) {
    const wanted =
      this.state.cadenceRpm > 0 ? (this.state.targetPowerW ?? this.legs()) : 0;
    // First-order response, time constant 0.5 s
    this.appliedPowerW +=
      (wanted - this.appliedPowerW) * Math.min(1, dtS / 0.5);
    const power = Math.round(this.appliedPowerW);
    // Flags: cadence (2), power (6), heart rate (9); speed first (bit 0 clear)
    this.bikeData.notify(
      new ByteWriter()
        .uint16((1 << 2) | (1 << 6) | (1 << 9))
        .uint16(0) // the trainer's own speed: unused, World computes its own
        .uint16(Math.round(this.state.cadenceRpm * 2))
        .sint16(power)
        .uint8(0) // no heart rate from the trainer itself
        .build(),
    );
    this.heartRate.notify(
      new ByteWriter()
        .uint8(0x06) // uint8 value, skin contact
        .uint8(Math.round(this.state.heartRateBpm))
        .build(),
    );
  }
}

export class VirtualTransport implements Transport {
  readonly kind = 'virtual' as const;

  constructor(readonly device: VirtualTrainer = new VirtualTrainer()) {}

  async isAvailable() {
    return true;
  }

  async request(role: SensorRole): Promise<Peripheral> {
    return role === 'heartRate'
      ? this.device.heartRateMonitor
      : this.device.trainer;
  }
}
