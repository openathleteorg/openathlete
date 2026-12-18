import { ByteReader, clamp } from '../bytes';

/**
 * ANT+ Fitness Equipment (FE-C) over Bluetooth, as Tacx trainers speak it:
 * whole ANT messages travel through a UART-like service, the data pages
 * inside them are those of the ANT+ FE-C device profile (rev. 5.0). Page and
 * byte numbers below are that profile's.
 *
 * A message: sync 0xA4, length 9, message id, channel, 8 data bytes, then
 * the XOR of every byte before it.
 */

const SYNC = 0xa4;
const BROADCAST = 0x4e;
const ACKNOWLEDGED = 0x4f;
/** The channel Tacx uses for FE-C over BLE */
const CHANNEL = 0x05;
const RESERVED = 0xff;

export const FEC_PAGE = {
  GENERAL_FE: 0x10,
  TRAINER_DATA: 0x19,
  TARGET_POWER: 0x31,
  WIND_RESISTANCE: 0x32,
  TRACK_RESISTANCE: 0x33,
  USER_CONFIGURATION: 0x37,
} as const;

const checksum = (bytes: ArrayLike<number>, length: number) => {
  let sum = 0;
  for (let i = 0; i < length; i++) sum ^= bytes[i];
  return sum;
};

/** An acknowledged message carrying one 8-byte page, for the write side */
export function fecMessage(page: number[]): Uint8Array {
  const bytes = [SYNC, 9, ACKNOWLEDGED, CHANNEL, ...page];
  return Uint8Array.from([...bytes, checksum(bytes, bytes.length)]);
}

export interface FecReading {
  powerW?: number;
  cadenceRpm?: number;
  speedKmh?: number;
  heartRateBpm?: number;
}

/**
 * Reads the data pages out of what the trainer notified. A notification
 * usually holds one message, but nothing promises it: bytes are taken as a
 * stream, and a message cut across two notifications waits for its end.
 */
export class FecStream {
  private buffer: number[] = [];

  push(data: DataView | Uint8Array): FecReading[] {
    const reader = new ByteReader(data);
    while (reader.has(1)) this.buffer.push(reader.uint8());
    const readings: FecReading[] = [];
    for (;;) {
      const start = this.buffer.indexOf(SYNC);
      if (start < 0) {
        this.buffer = [];
        break;
      }
      if (start > 0) this.buffer.splice(0, start);
      if (this.buffer.length < 2) break;
      // Data messages carry 9 bytes: another length is a stray 0xA4
      if (this.buffer[1] !== 9) {
        this.buffer.shift();
        continue;
      }
      const total = this.buffer[1] + 4;
      if (this.buffer.length < total) break;
      const message = this.buffer.splice(0, total);
      // A bad checksum is a stray 0xA4 inside other bytes: look further
      if (checksum(message, total - 1) !== message[total - 1]) {
        this.buffer.unshift(...message.slice(1));
        continue;
      }
      if (message[2] !== BROADCAST && message[2] !== ACKNOWLEDGED) continue;
      const reading = parseFecPage(message.slice(4, 12));
      if (reading) readings.push(reading);
    }
    return readings;
  }
}

/** Page 16 (general FE data) and 25 (trainer data); others say nothing new */
export function parseFecPage(page: number[]): FecReading | null {
  if (page.length < 8) return null;
  if (page[0] === FEC_PAGE.GENERAL_FE) {
    const reading: FecReading = {
      // 0.001 m/s
      speedKmh: ((page[4] | (page[5] << 8)) / 1000) * 3.6,
    };
    if (page[6] !== RESERVED && page[6] > 0) reading.heartRateBpm = page[6];
    return reading;
  }
  if (page[0] === FEC_PAGE.TRAINER_DATA) {
    const reading: FecReading = {
      // 12 bits: byte 5, then the low nibble of byte 6
      powerW: page[5] | ((page[6] & 0x0f) << 8),
    };
    if (page[2] !== RESERVED) reading.cadenceRpm = page[2];
    return reading;
  }
  return null;
}

/** Page 49: ERG, in 0.25 W */
export function fecTargetPower(watts: number): Uint8Array {
  const value = Math.round(clamp(watts, 0, 4000) * 4);
  return fecMessage([
    FEC_PAGE.TARGET_POWER,
    RESERVED,
    RESERVED,
    RESERVED,
    RESERVED,
    RESERVED,
    value & 0xff,
    value >> 8,
  ]);
}

/**
 * Page 50: air. FE-C's coefficient is Cd·A·ρ, twice the ½·ρ·Cd·A FTMS
 * names wind resistance, in 0.01 kg/m; the wind in km/h offset by 127;
 * no drafting (1.00).
 */
export function fecWindResistance(
  windResistanceKgM: number,
  windSpeedMs: number,
): Uint8Array {
  return fecMessage([
    FEC_PAGE.WIND_RESISTANCE,
    RESERVED,
    RESERVED,
    RESERVED,
    RESERVED,
    Math.round(clamp(windResistanceKgM * 2, 0, 1.86) * 100),
    Math.round(clamp(windSpeedMs * 3.6, -127, 127)) + 127,
    100,
  ]);
}

/**
 * Page 51: the road. Grade in 0.01 % offset by −200 %, rolling resistance
 * in 5·10⁻⁵.
 */
export function fecTrackResistance(
  gradePercent: number,
  crr: number,
): Uint8Array {
  const grade = Math.round((clamp(gradePercent, -200, 200) + 200) * 100);
  return fecMessage([
    FEC_PAGE.TRACK_RESISTANCE,
    RESERVED,
    RESERVED,
    RESERVED,
    RESERVED,
    grade & 0xff,
    grade >> 8,
    Math.round(clamp(crr, 0, 0.0127) / 0.00005),
  ]);
}

/** A road bike, for page 55: the trainer only needs a plausible one */
const BIKE_KG = 9;
const WHEEL_DIAMETER_M = 0.7;

/**
 * Page 55: who rides. Rider in 0.01 kg, bike in 0.05 kg over 12 bits (the
 * high nibble of byte 4, then byte 5), wheel diameter in 0.01 m, no gear
 * ratio given (0).
 */
export function fecUserConfiguration(totalMassKg: number): Uint8Array {
  const rider = Math.round(clamp(totalMassKg - BIKE_KG, 20, 200) * 100);
  const bike = Math.round(BIKE_KG / 0.05);
  return fecMessage([
    FEC_PAGE.USER_CONFIGURATION,
    rider & 0xff,
    rider >> 8,
    RESERVED,
    (bike & 0x0f) << 4,
    bike >> 4,
    Math.round(WHEEL_DIAMETER_M * 100),
    0,
  ]);
}
