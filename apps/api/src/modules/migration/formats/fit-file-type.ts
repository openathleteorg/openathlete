/** FIT profile `file` values that matter here */
export const FIT_FILE_TYPE = { ACTIVITY: 4, WORKOUT: 5 } as const;

/**
 * The `type` of a FIT file's file_id message, read from its first records
 * without decoding the rest: a Garmin export holds tens of thousands of
 * monitoring, sleep and settings files next to a few hundred activities.
 * Null when the file is not FIT or does not start with its file_id.
 */
export function fitFileType(bytes: Uint8Array): number | null {
  const headerSize = bytes[0];
  if (
    bytes.length < 14 ||
    (headerSize !== 12 && headerSize !== 14) ||
    String.fromCharCode(...bytes.subarray(8, 12)) !== '.FIT'
  ) {
    return null;
  }
  const definitions = new Map<
    number,
    { global: number; fields: [number, number][]; devBytes: number }
  >();
  let offset = headerSize;
  // file_id comes first by the spec; a few records leave room for oddities
  for (let record = 0; record < 8 && offset < bytes.length; record++) {
    const header = bytes[offset++];
    if (header & 0x80) return null; // compressed timestamp before file_id
    const local = header & 0x0f;
    if (header & 0x40) {
      const bigEndian = bytes[offset + 1] === 1;
      const global = bigEndian
        ? (bytes[offset + 2] << 8) | bytes[offset + 3]
        : bytes[offset + 2] | (bytes[offset + 3] << 8);
      const count = bytes[offset + 4];
      offset += 5;
      const fields: [number, number][] = [];
      for (let i = 0; i < count; i++, offset += 3) {
        fields.push([bytes[offset], bytes[offset + 1]]);
      }
      let devBytes = 0;
      if (header & 0x20) {
        const devCount = bytes[offset++];
        for (let i = 0; i < devCount; i++, offset += 3) {
          devBytes += bytes[offset + 1];
        }
      }
      definitions.set(local, { global, fields, devBytes });
      continue;
    }
    const definition = definitions.get(local);
    if (!definition) return null;
    if (definition.global === 0) {
      let at = offset;
      for (const [field, size] of definition.fields) {
        if (field === 0) return at < bytes.length ? bytes[at] : null;
        at += size;
      }
      return null;
    }
    offset +=
      definition.fields.reduce((sum, [, size]) => sum + size, 0) +
      definition.devBytes;
  }
  return null;
}
