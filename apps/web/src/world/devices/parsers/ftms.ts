import { ByteReader, ByteWriter, clamp } from '../bytes';

/**
 * Fitness Machine Service 1.0 (Bluetooth SIG, 2017), and the GATT
 * Specification Supplement for its characteristics' fields. Section numbers
 * below are those of FTMS v1.0.
 */

export interface IndoorBikeData {
  /** km/h, as the trainer computes it from its flywheel */
  speedKmh?: number;
  averageSpeedKmh?: number;
  cadenceRpm?: number;
  averageCadenceRpm?: number;
  distanceM?: number;
  resistanceLevel?: number;
  powerW?: number;
  averagePowerW?: number;
  energyKcal?: number;
  heartRateBpm?: number;
  elapsedS?: number;
  remainingS?: number;
}

/** Indoor Bike Data (0x2AD2), FTMS 4.9 */
export function parseIndoorBikeData(
  data: DataView | Uint8Array,
): IndoorBikeData {
  const reader = new ByteReader(data);
  const flags = reader.uint16();
  const out: IndoorBikeData = {};
  const bit = (n: number) => (flags & (1 << n)) !== 0;

  // Fields follow in flag order; one cut short ends the payload, since
  // anything read past it would be misaligned
  const fields: [present: boolean, bytes: number, read: () => void][] = [
    // Bit 0 is "More Data": the speed field is there when it is 0, not 1
    [!bit(0), 2, () => (out.speedKmh = reader.uint16() / 100)],
    [bit(1), 2, () => (out.averageSpeedKmh = reader.uint16() / 100)],
    [bit(2), 2, () => (out.cadenceRpm = reader.uint16() / 2)],
    [bit(3), 2, () => (out.averageCadenceRpm = reader.uint16() / 2)],
    [bit(4), 3, () => (out.distanceM = reader.uint24())],
    [bit(5), 2, () => (out.resistanceLevel = reader.sint16())],
    [bit(6), 2, () => (out.powerW = reader.sint16())],
    [bit(7), 2, () => (out.averagePowerW = reader.sint16())],
    // Total energy, then energy per hour (uint16) and per minute (uint8)
    [bit(8), 5, () => ((out.energyKcal = reader.uint16()), reader.skip(3))],
    [bit(9), 1, () => (out.heartRateBpm = reader.uint8())],
    [bit(10), 1, () => reader.skip(1)], // metabolic equivalent
    [bit(11), 2, () => (out.elapsedS = reader.uint16())],
    [bit(12), 2, () => (out.remainingS = reader.uint16())],
  ];
  for (const [present, bytes, read] of fields) {
    if (!present) continue;
    if (!reader.has(bytes)) break;
    read();
  }
  return out;
}

export interface FitnessMachineFeatures {
  cadence: boolean;
  power: boolean;
  heartRate: boolean;
  /** Target setting features */
  targetPower: boolean;
  targetResistance: boolean;
  simulation: boolean;
  wheelCircumference: boolean;
  spinDown: boolean;
}

/** Fitness Machine Feature (0x2ACC), FTMS 4.3: two 32-bit fields */
export function parseFitnessMachineFeature(
  data: DataView | Uint8Array,
): FitnessMachineFeatures {
  const reader = new ByteReader(data);
  const machine = reader.uint32();
  const target = reader.has(4) ? reader.uint32() : 0;
  const m = (n: number) => (machine & (1 << n)) !== 0;
  const t = (n: number) => (target & (1 << n)) !== 0;
  return {
    cadence: m(1),
    heartRate: m(10),
    power: m(14),
    targetResistance: t(2),
    targetPower: t(3),
    simulation: t(13),
    wheelCircumference: t(14),
    spinDown: t(15),
  };
}

export interface PowerRange {
  minW: number;
  maxW: number;
  incrementW: number;
}

/** Supported Power Range (0x2AD8), FTMS 4.14 */
export function parseSupportedPowerRange(
  data: DataView | Uint8Array,
): PowerRange {
  const reader = new ByteReader(data);
  return {
    minW: reader.sint16(),
    maxW: reader.sint16(),
    incrementW: reader.uint16(),
  };
}

/** Fitness Machine Control Point op codes, FTMS 4.16.1 table 4.15 */
export const FTMS_OP = {
  REQUEST_CONTROL: 0x00,
  RESET: 0x01,
  SET_TARGET_RESISTANCE: 0x04,
  SET_TARGET_POWER: 0x05,
  START_OR_RESUME: 0x07,
  STOP_OR_PAUSE: 0x08,
  SET_INDOOR_BIKE_SIMULATION: 0x11,
  SET_WHEEL_CIRCUMFERENCE: 0x12,
  RESPONSE: 0x80,
} as const;

/** Result codes, FTMS 4.16.2.22 table 4.24 */
export const FTMS_RESULT = {
  SUCCESS: 0x01,
  NOT_SUPPORTED: 0x02,
  INVALID_PARAMETER: 0x03,
  FAILED: 0x04,
  CONTROL_NOT_PERMITTED: 0x05,
} as const;

export const ftmsRequestControl = () =>
  new ByteWriter().uint8(FTMS_OP.REQUEST_CONTROL).build();

export const ftmsReset = () => new ByteWriter().uint8(FTMS_OP.RESET).build();

export const ftmsStart = () =>
  new ByteWriter().uint8(FTMS_OP.START_OR_RESUME).build();

/** ERG: the trainer holds this power whatever the cadence (sint16, 1 W) */
export function ftmsTargetPower(watts: number): Uint8Array {
  return new ByteWriter()
    .uint8(FTMS_OP.SET_TARGET_POWER)
    .sint16(Math.round(clamp(watts, 0, 4000)))
    .build();
}

/** Resistance level, uint8 with a resolution of 0.1 (unitless) */
export function ftmsTargetResistance(level: number): Uint8Array {
  return new ByteWriter()
    .uint8(FTMS_OP.SET_TARGET_RESISTANCE)
    .uint8(Math.round(clamp(level, 0, 25.5) * 10))
    .build();
}

export interface SimulationParameters {
  /** m/s, positive for a headwind */
  windSpeedMs: number;
  /** % (5 for a 5% climb) */
  gradePercent: number;
  /** Rolling resistance coefficient, dimensionless */
  crr: number;
  /**
   * Wind resistance coefficient in kg/m: ½·ρ·CdA, the factor of the
   * squared air speed in the drag force (FTMS 4.16.2.18)
   */
  windResistanceKgM: number;
  /**
   * Rider and bike, kg: FTMS leaves the weight to the trainer, the older
   * protocols ask for it
   */
  massKg?: number;
}

/**
 * SIM mode (op code 0x11, FTMS 4.16.2.18): the trainer computes its own
 * resistance from the road. Resolutions: wind 0.001 m/s (sint16),
 * grade 0.01 % (sint16), Crr 0.0001 (uint8), Cw 0.01 kg/m (uint8).
 */
export function ftmsSimulation(params: SimulationParameters): Uint8Array {
  return new ByteWriter()
    .uint8(FTMS_OP.SET_INDOOR_BIKE_SIMULATION)
    .sint16(Math.round(clamp(params.windSpeedMs, -32, 32) * 1000))
    .sint16(Math.round(clamp(params.gradePercent, -40, 40) * 100))
    .uint8(Math.round(clamp(params.crr, 0, 0.0255) * 10000))
    .uint8(Math.round(clamp(params.windResistanceKgM, 0, 2.55) * 100))
    .build();
}

export interface ControlPointResponse {
  requestOp: number;
  result: number;
}

/** Indications on the control point: 0x80, request op code, result */
export function parseControlPointResponse(
  data: DataView | Uint8Array,
): ControlPointResponse | null {
  const reader = new ByteReader(data);
  if (!reader.has(3) || reader.uint8() !== FTMS_OP.RESPONSE) return null;
  return { requestOp: reader.uint8(), result: reader.uint8() };
}
