/**
 * Reads a GATT payload field after field. Bluetooth SIG characteristics are
 * little-endian (Core Specification, Vol 3, Part G, 3.3.3), so every read is.
 */
export class ByteReader {
  private offset = 0;
  private readonly view: DataView;

  constructor(data: DataView | ArrayBuffer | Uint8Array) {
    if (data instanceof DataView) this.view = data;
    else if (data instanceof Uint8Array)
      this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    else this.view = new DataView(data);
  }

  get remaining(): number {
    return this.view.byteLength - this.offset;
  }

  /** True when `bytes` more can be read: a truncated payload drops the field */
  has(bytes: number): boolean {
    return this.remaining >= bytes;
  }

  uint8(): number {
    const value = this.view.getUint8(this.offset);
    this.offset += 1;
    return value;
  }

  uint16(): number {
    const value = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return value;
  }

  sint16(): number {
    const value = this.view.getInt16(this.offset, true);
    this.offset += 2;
    return value;
  }

  uint24(): number {
    const value =
      this.view.getUint8(this.offset) |
      (this.view.getUint8(this.offset + 1) << 8) |
      (this.view.getUint8(this.offset + 2) << 16);
    this.offset += 3;
    return value;
  }

  uint32(): number {
    const value = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return value;
  }

  skip(bytes: number): void {
    this.offset += bytes;
  }
}

/** Builds a little-endian payload, for the control points */
export class ByteWriter {
  private readonly bytes: number[] = [];

  uint8(value: number): this {
    this.bytes.push(value & 0xff);
    return this;
  }

  uint16(value: number): this {
    this.bytes.push(value & 0xff, (value >> 8) & 0xff);
    return this;
  }

  sint16(value: number): this {
    return this.uint16(value < 0 ? 0x10000 + value : value);
  }

  build(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

/** Test and fixture helper: "05 00 c8 00" → bytes */
export function hex(value: string): Uint8Array {
  const clean = value.replace(/[^0-9a-f]/gi, '');
  return Uint8Array.from(
    clean.match(/.{2}/g)?.map((byte) => parseInt(byte, 16)) ?? [],
  );
}

export const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));
