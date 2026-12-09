import { CHARACTERISTIC, PROPRIETARY, SERVICE } from './gatt';
import { CommandPacer } from './pacer';
import {
  parseCscMeasurement,
  parseCyclingPowerMeasurement,
} from './parsers/cycling-power';
import {
  FecStream,
  fecTargetPower,
  fecTrackResistance,
  fecUserConfiguration,
  fecWindResistance,
} from './parsers/fec';
import {
  FTMS_RESULT,
  type FitnessMachineFeatures,
  type PowerRange,
  type SimulationParameters,
  ftmsRequestControl,
  ftmsSimulation,
  ftmsStart,
  ftmsTargetPower,
  parseControlPointResponse,
  parseFitnessMachineFeature,
  parseIndoorBikeData,
  parseSupportedPowerRange,
} from './parsers/ftms';
import { parseHeartRateMeasurement } from './parsers/heart-rate';
import {
  parseWahooResponse,
  wahooErg,
  wahooGrade,
  wahooSim,
  wahooUnlock,
  wahooWindSpeed,
} from './parsers/wahoo';
import { crankRate } from './revolutions';
import type { Characteristic, Peripheral, SensorRole } from './transport';

export interface Reading {
  powerW?: number;
  cadenceRpm?: number;
  speedKmh?: number;
  heartRateBpm?: number;
}

export type Protocol =
  'ftms' | 'fe-c' | 'wahoo' | 'cycling-power' | 'csc' | 'heart-rate';

export interface TrainerControl {
  readonly erg: boolean;
  readonly simulation: boolean;
  readonly powerRange: PowerRange | null;
  /** ERG: hold this power. Only the latest command is sent */
  setTargetPower(watts: number): void;
  /** SIM: the road the trainer should feel like */
  setSimulation(params: SimulationParameters): void;
}

export interface Device {
  readonly role: SensorRole;
  readonly protocol: Protocol;
  readonly peripheral: Peripheral;
  readonly control: TrainerControl | null;
  onReading(listener: (reading: Reading) => void): () => void;
  stop(): void;
}

export class UnsupportedDeviceError extends Error {
  constructor(readonly reason: 'no-service') {
    super(reason);
  }
}

/** Local clock in seconds, injectable for tests */
export type Clock = () => number;
const defaultClock: Clock = () => performance.now() / 1000;

class Emitter<T> {
  private readonly listeners = new Set<(value: T) => void>();
  on(listener: (value: T) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  emit(value: T) {
    for (const listener of this.listeners) listener(value);
  }
}

abstract class BaseDevice implements Device {
  protected readonly readings = new Emitter<Reading>();
  protected readonly cleanups: (() => void)[] = [];
  control: TrainerControl | null = null;

  constructor(
    readonly role: SensorRole,
    readonly protocol: Protocol,
    readonly peripheral: Peripheral,
  ) {}

  onReading(listener: (reading: Reading) => void) {
    return this.readings.on(listener);
  }

  stop() {
    for (const cleanup of this.cleanups.splice(0)) cleanup();
  }

  protected async listen(
    characteristic: Characteristic | null,
    handle: (value: DataView) => void,
  ) {
    if (!characteristic) throw new UnsupportedDeviceError('no-service');
    this.cleanups.push(await characteristic.subscribe(handle));
  }
}

/** Fitness Machine Service: data, and ERG and SIM through the control point */
export class FtmsTrainer extends BaseDevice {
  features: FitnessMachineFeatures | null = null;
  private controlPoint: Characteristic | null = null;
  private inFlight = false;
  private pending: Uint8Array | null = null;
  private readonly preamble: Uint8Array[] = [];
  private hasControl = false;
  private responseTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(peripheral: Peripheral) {
    super('trainer', 'ftms', peripheral);
  }

  async start() {
    const char = (uuid: string) =>
      this.peripheral.characteristic(SERVICE.FITNESS_MACHINE, uuid);
    this.features = await char(CHARACTERISTIC.FTMS_FEATURE)
      .then((c) => c?.read())
      .then((v) => (v ? parseFitnessMachineFeature(v) : null))
      .catch(() => null);
    const powerRange = await char(CHARACTERISTIC.FTMS_SUPPORTED_POWER_RANGE)
      .then((c) => c?.read())
      .then((v) => (v ? parseSupportedPowerRange(v) : null))
      .catch(() => null);

    await this.listen(await char(CHARACTERISTIC.FTMS_INDOOR_BIKE_DATA), (v) => {
      const data = parseIndoorBikeData(v);
      this.readings.emit({
        powerW: data.powerW,
        cadenceRpm: data.cadenceRpm,
        speedKmh: data.speedKmh,
        heartRateBpm: data.heartRateBpm || undefined,
      });
    });

    this.controlPoint = await char(CHARACTERISTIC.FTMS_CONTROL_POINT);
    if (this.controlPoint) {
      this.cleanups.push(
        await this.controlPoint.subscribe((v) => this.onResponse(v)),
      );
      this.cleanups.push(() => {
        if (this.responseTimer) clearTimeout(this.responseTimer);
      });
      // Some trainers do not fill in the feature bits: try anyway when unsure
      const unknown = this.features === null;
      this.control = {
        erg: unknown || !!this.features?.targetPower,
        simulation: unknown || !!this.features?.simulation,
        powerRange,
        setTargetPower: (watts) =>
          this.send(
            ftmsTargetPower(
              powerRange
                ? Math.min(powerRange.maxW, Math.max(powerRange.minW, watts))
                : watts,
            ),
          ),
        setSimulation: (params) => this.send(ftmsSimulation(params)),
      };
    }
  }

  /**
   * The control point takes one command at a time and answers each one
   * (FTMS 4.16.1). A command waiting behind another is replaced by a newer
   * one: only the latest target or road matters.
   */
  private send(command: Uint8Array) {
    this.pending = command;
    this.flush();
  }

  private flush() {
    if (this.inFlight || !this.controlPoint) return;
    if (!this.hasControl && this.pending) {
      // Request Control, then Start, before the first target (FTMS 4.16.2)
      this.hasControl = true;
      this.preamble.push(ftmsRequestControl(), ftmsStart());
    }
    const command = this.preamble.shift() ?? this.pending;
    if (!command) return;
    if (command === this.pending) this.pending = null;
    this.inFlight = true;
    void this.write(command);
  }

  private async write(command: Uint8Array) {
    try {
      await this.controlPoint!.write(command);
      // An unanswered command must not block the next ones forever
      this.responseTimer = setTimeout(() => this.release(), 1000);
    } catch {
      this.release();
    }
  }

  private onResponse(value: DataView) {
    const response = parseControlPointResponse(value);
    if (!response) return;
    // A trainer that lost control (another app took it) asks again
    if (response.result === FTMS_RESULT.CONTROL_NOT_PERMITTED)
      this.hasControl = false;
    this.release();
  }

  private release() {
    if (this.responseTimer) clearTimeout(this.responseTimer);
    this.responseTimer = null;
    this.inFlight = false;
    this.flush();
  }
}

/** Typical rider and bike, kg, until the ride says otherwise */
const DEFAULT_MASS_KG = 84;

/** ms between two FE-C commands: Tacx trainers take about four a second */
export const FEC_COMMAND_GAP_MS = 250;

/**
 * Tacx trainers from before FTMS (Flux, Neo, Vortex, Bushido... on older
 * firmware): ANT+ FE-C pages through Tacx's BLE service, data and control
 * alike. They do not answer commands over BLE, so they are paced instead.
 */
export class FecTrainer extends BaseDevice {
  private readonly stream = new FecStream();
  /** Air, rider weight: sent again only when they change */
  private sentAir = '';
  private sentMass = 0;

  constructor(peripheral: Peripheral) {
    super('trainer', 'fe-c', peripheral);
  }

  async start() {
    const char = (uuid: string) =>
      this.peripheral.characteristic(PROPRIETARY.TACX_FEC, uuid);
    await this.listen(await char(PROPRIETARY.TACX_FEC_NOTIFY), (v) => {
      for (const reading of this.stream.push(v)) this.readings.emit(reading);
    });
    const write = await char(PROPRIETARY.TACX_FEC_WRITE);
    if (!write) return;
    const pacer = new CommandPacer(
      (command) => write.write(command),
      FEC_COMMAND_GAP_MS,
    );
    this.cleanups.push(() => pacer.stop());
    this.control = {
      erg: true,
      simulation: true,
      powerRange: null,
      setTargetPower: (watts) => {
        // Back to SIM later: the air goes out again then
        this.sentAir = '';
        pacer.send('road', fecTargetPower(watts));
      },
      setSimulation: (params) => {
        const mass = Math.round(params.massKg ?? DEFAULT_MASS_KG);
        if (mass !== this.sentMass) {
          this.sentMass = mass;
          pacer.send('rider', fecUserConfiguration(mass));
        }
        const air = `${params.windResistanceKgM.toFixed(3)}/${params.windSpeedMs.toFixed(1)}`;
        if (air !== this.sentAir) {
          this.sentAir = air;
          pacer.send(
            'air',
            fecWindResistance(params.windResistanceKgM, params.windSpeedMs),
          );
        }
        pacer.send('road', fecTrackResistance(params.gradePercent, params.crr));
      },
    };
  }
}

/**
 * KICKRs and other Wahoo trainers from before FTMS: Cycling Power for the
 * data, Wahoo's own characteristic inside it for ERG and SIM. It answers
 * each command, so the next one waits for the answer.
 */
export class WahooTrainer extends BaseDevice {
  private readonly cadence = crankRate();
  private sentSim = '';

  constructor(
    peripheral: Peripheral,
    private readonly clock: Clock = defaultClock,
  ) {
    super('trainer', 'wahoo', peripheral);
  }

  async start() {
    const char = (uuid: string) =>
      this.peripheral.characteristic(SERVICE.CYCLING_POWER, uuid);
    await this.listen(
      await char(CHARACTERISTIC.CYCLING_POWER_MEASUREMENT),
      (v) => {
        const data = parseCyclingPowerMeasurement(v);
        const reading: Reading = { powerW: data.powerW };
        if (data.crank)
          reading.cadenceRpm = this.cadence.push(data.crank, this.clock()) * 60;
        this.readings.emit(reading);
      },
    );
    const control = await char(PROPRIETARY.WAHOO_TRAINER);
    if (!control) return;
    const pacer = new CommandPacer((command) => control.write(command), 1000);
    this.cleanups.push(() => pacer.stop());
    // Answers come as notifications: they must be on before the first write
    this.cleanups.push(
      await control.subscribe((v) => {
        if (parseWahooResponse(v)) pacer.answered();
      }),
    );
    pacer.sendFirst(wahooUnlock());
    this.control = {
      erg: true,
      simulation: true,
      powerRange: null,
      setTargetPower: (watts) => {
        this.sentSim = '';
        pacer.send('road', wahooErg(watts));
      },
      setSimulation: (params) => {
        const sim = wahooSim(
          params.massKg ?? DEFAULT_MASS_KG,
          params.crr,
          params.windResistanceKgM,
        );
        const key = sim.join(',');
        // The mode switch, then the road inside it
        if (key !== this.sentSim) {
          this.sentSim = key;
          pacer.sendFirst(sim);
          pacer.send('wind', wahooWindSpeed(params.windSpeedMs));
        }
        pacer.send('road', wahooGrade(params.gradePercent));
      },
    };
  }
}

/** Cycling Power: power, and cadence from the crank revolutions */
export class PowerMeter extends BaseDevice {
  private readonly cadence = crankRate();

  constructor(
    role: SensorRole,
    peripheral: Peripheral,
    private readonly clock: Clock = defaultClock,
  ) {
    super(role, 'cycling-power', peripheral);
  }

  async start() {
    await this.listen(
      await this.peripheral.characteristic(
        SERVICE.CYCLING_POWER,
        CHARACTERISTIC.CYCLING_POWER_MEASUREMENT,
      ),
      (v) => {
        const data = parseCyclingPowerMeasurement(v);
        const reading: Reading = { powerW: data.powerW };
        if (data.crank)
          reading.cadenceRpm = this.cadence.push(data.crank, this.clock()) * 60;
        this.readings.emit(reading);
      },
    );
  }
}

export class CadenceSensor extends BaseDevice {
  private readonly cadence = crankRate();

  constructor(
    peripheral: Peripheral,
    private readonly clock: Clock = defaultClock,
  ) {
    super('cadence', 'csc', peripheral);
  }

  async start() {
    await this.listen(
      await this.peripheral.characteristic(
        SERVICE.CYCLING_SPEED_CADENCE,
        CHARACTERISTIC.CSC_MEASUREMENT,
      ),
      (v) => {
        const data = parseCscMeasurement(v);
        if (data.crank)
          this.readings.emit({
            cadenceRpm: this.cadence.push(data.crank, this.clock()) * 60,
          });
      },
    );
  }
}

export class HeartRateMonitor extends BaseDevice {
  constructor(peripheral: Peripheral) {
    super('heartRate', 'heart-rate', peripheral);
  }

  async start() {
    await this.listen(
      await this.peripheral.characteristic(
        SERVICE.HEART_RATE,
        CHARACTERISTIC.HEART_RATE_MEASUREMENT,
      ),
      (v) => {
        const data = parseHeartRateMeasurement(v);
        if (data.contact !== false && data.bpm > 0)
          this.readings.emit({ heartRateBpm: data.bpm });
      },
    );
  }
}

/**
 * Picks the protocol a device speaks for the role it was chosen for. A
 * trainer prefers FTMS, the standard; then Tacx's FE-C and Wahoo's own
 * control, for the trainers from before it; Cycling Power alone is read
 * only.
 */
export async function createDevice(
  role: SensorRole,
  peripheral: Peripheral,
  clock: Clock = defaultClock,
): Promise<Device> {
  const has = (service: string) => peripheral.hasService(service);
  let device:
    | FtmsTrainer
    | FecTrainer
    | WahooTrainer
    | PowerMeter
    | CadenceSensor
    | HeartRateMonitor;
  if (role === 'heartRate') {
    device = new HeartRateMonitor(peripheral);
  } else if (role === 'trainer' && (await has(SERVICE.FITNESS_MACHINE))) {
    device = new FtmsTrainer(peripheral);
  } else if (role === 'trainer' && (await has(PROPRIETARY.TACX_FEC))) {
    device = new FecTrainer(peripheral);
  } else if (
    role === 'trainer' &&
    (await peripheral.characteristic(
      SERVICE.CYCLING_POWER,
      PROPRIETARY.WAHOO_TRAINER,
    ))
  ) {
    device = new WahooTrainer(peripheral, clock);
  } else if (role === 'cadence' && (await has(SERVICE.CYCLING_SPEED_CADENCE))) {
    device = new CadenceSensor(peripheral, clock);
  } else if (await has(SERVICE.CYCLING_POWER)) {
    device = new PowerMeter(role, peripheral, clock);
  } else {
    throw new UnsupportedDeviceError('no-service');
  }
  await device.start();
  return device;
}
