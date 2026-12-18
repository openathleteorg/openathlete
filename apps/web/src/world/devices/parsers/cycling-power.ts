import { ByteReader } from '../bytes';

/** Cumulative revolutions and the time of the last one, in seconds */
export interface RevolutionSample {
  revolutions: number;
  eventTimeS: number;
}

export interface CyclingPowerMeasurement {
  powerW: number;
  /** % of the power on the right pedal, when the meter says which */
  balanceRightPercent?: number;
  wheel?: RevolutionSample;
  crank?: RevolutionSample;
  accumulatedEnergyKj?: number;
}

/**
 * Cycling Power Measurement (0x2A63), Cycling Power Service 1.1 section 3.2
 * and the GATT Specification Supplement. Wheel event times count in 1/2048 s,
 * crank event times in 1/1024 s.
 */
export function parseCyclingPowerMeasurement(
  data: DataView | Uint8Array,
): CyclingPowerMeasurement {
  const reader = new ByteReader(data);
  const flags = reader.uint16();
  const bit = (n: number) => (flags & (1 << n)) !== 0;
  const out: CyclingPowerMeasurement = { powerW: reader.sint16() };

  // As in FTMS, a field cut short ends the payload
  const fields: [present: boolean, bytes: number, read: () => void][] = [
    [
      bit(0),
      1,
      () => {
        // Resolution 1/2 %: the share of the pedal bit 1 names (1: left),
        // and no side at all when it is 0
        const share = reader.uint8() / 2;
        if (bit(1)) out.balanceRightPercent = 100 - share;
      },
    ],
    [bit(2), 2, () => reader.skip(2)], // accumulated torque
    [
      bit(4),
      6,
      () =>
        (out.wheel = {
          revolutions: reader.uint32(),
          eventTimeS: reader.uint16() / 2048,
        }),
    ],
    [
      bit(5),
      4,
      () =>
        (out.crank = {
          revolutions: reader.uint16(),
          eventTimeS: reader.uint16() / 1024,
        }),
    ],
    [bit(6), 4, () => reader.skip(4)], // extreme forces
    [bit(7), 4, () => reader.skip(4)], // extreme torques
    [bit(8), 3, () => reader.skip(3)], // extreme angles
    [bit(9), 2, () => reader.skip(2)], // top dead spot
    [bit(10), 2, () => reader.skip(2)], // bottom dead spot
    [bit(11), 2, () => (out.accumulatedEnergyKj = reader.uint16())],
  ];
  for (const [present, bytes, read] of fields) {
    if (!present) continue;
    if (!reader.has(bytes)) break;
    read();
  }
  return out;
}

export interface CscMeasurement {
  wheel?: RevolutionSample;
  crank?: RevolutionSample;
}

/**
 * CSC Measurement (0x2A5B), Cycling Speed and Cadence Service 1.0 section
 * 3.1: both event times in 1/1024 s here, unlike Cycling Power.
 */
export function parseCscMeasurement(
  data: DataView | Uint8Array,
): CscMeasurement {
  const reader = new ByteReader(data);
  const flags = reader.uint8();
  const out: CscMeasurement = {};
  if (flags & 0x01) {
    if (!reader.has(6)) return out;
    out.wheel = {
      revolutions: reader.uint32(),
      eventTimeS: reader.uint16() / 1024,
    };
  }
  if (flags & 0x02 && reader.has(4)) {
    out.crank = {
      revolutions: reader.uint16(),
      eventTimeS: reader.uint16() / 1024,
    };
  }
  return out;
}
