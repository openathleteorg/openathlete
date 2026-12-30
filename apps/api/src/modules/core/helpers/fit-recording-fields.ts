import {
  type RecordingMetadata,
  readRecordingMetadata,
} from '@openathlete/shared';

export type RecordingDetails = {
  deviceName?: string;
  recordingMetadata?: RecordingMetadata;
};

export function fitRecordingFields(
  parsed: { fit?: RecordingDetails } | null,
  existingDeviceName?: string | null,
): RecordingDetails {
  const metadata = readRecordingMetadata(parsed?.fit?.recordingMetadata);
  return {
    ...(parsed?.fit?.deviceName && !existingDeviceName
      ? { deviceName: parsed.fit.deviceName }
      : {}),
    ...(metadata ? { recordingMetadata: metadata } : {}),
  };
}
