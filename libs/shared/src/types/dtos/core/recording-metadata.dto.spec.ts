import { describe, expect, it } from 'vitest';

import {
  readRecordingMetadata,
  recordingMetadataSchema,
} from './recording-metadata.dto';

describe('recording metadata', () => {
  it('accepts optional proven facts and reads invalid or older values as null', () => {
    expect(readRecordingMetadata({ version: 1, barometer: true })).toEqual({
      version: 1,
      barometer: true,
    });
    for (const value of [
      null,
      undefined,
      {},
      { version: 2 },
      { version: 1, barometer: false },
      { version: 1, serialNumber: 12345 },
    ]) {
      expect(readRecordingMetadata(value)).toBeNull();
    }
  });

  it('bounds names and equipment and accepts only declared roles', () => {
    expect(
      recordingMetadataSchema.safeParse({ version: 1, appName: 'x'.repeat(65) })
        .success,
    ).toBe(false);
    expect(
      recordingMetadataSchema.safeParse({
        version: 1,
        connectedEquipment: Array.from({ length: 11 }, () => ({
          role: 'unknown',
          name: 'A',
        })),
      }).success,
    ).toBe(false);
    expect(
      recordingMetadataSchema.safeParse({
        version: 1,
        connectedEquipment: [{ role: 'made_up', name: 'A' }],
      }).success,
    ).toBe(false);
    expect(
      recordingMetadataSchema.safeParse({
        version: 1,
        connectedEquipment: [
          { role: 'power', name: 'A' },
          { role: 'power', name: 'a' },
        ],
      }).success,
    ).toBe(false);
  });
});
