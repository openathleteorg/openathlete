import { ByteReader } from '../bytes';

export interface HeartRateMeasurement {
  bpm: number;
  /** False when the strap says it has lost skin contact */
  contact: boolean | null;
  /** Beat-to-beat intervals in ms */
  rrMs: number[];
}

/** Heart Rate Measurement (0x2A37), Heart Rate Service 1.0 section 3.1 */
export function parseHeartRateMeasurement(
  data: DataView | Uint8Array,
): HeartRateMeasurement {
  const reader = new ByteReader(data);
  const flags = reader.uint8();
  const bpm = flags & 0x01 ? reader.uint16() : reader.uint8();
  // Bits 1-2: 0b10 contact lost, 0b11 contact, other values: not supported
  const contactBits = (flags >> 1) & 0x03;
  const contact = contactBits === 3 ? true : contactBits === 2 ? false : null;
  if (flags & 0x08 && reader.has(2)) reader.skip(2); // energy expended
  const rrMs: number[] = [];
  if (flags & 0x10) {
    while (reader.has(2))
      rrMs.push(Math.round((reader.uint16() / 1024) * 1000));
  }
  return { bpm, contact, rrMs };
}
