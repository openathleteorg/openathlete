import { m } from '@/paraglide/messages';

import {
  type ActivityEvent,
  type RecordingEquipmentRole,
  readRecordingMetadata,
} from '@openathlete/shared';

function roleLabel(role: RecordingEquipmentRole): string {
  switch (role) {
    case 'power':
      return m.power();
    case 'heart_rate':
      return m.heart_rate();
    case 'speed':
      return m.speed();
    case 'cadence':
      return m.cadence();
    case 'speed_cadence':
      return `${m.speed()} / ${m.cadence()}`;
    case 'trainer':
      return m.recording_trainer();
    case 'unknown':
      return m.recording_unknown_role();
  }
}

export function ActivityRecordingMetadata({
  event,
}: {
  event: Pick<ActivityEvent, 'deviceName' | 'recordingMetadata'>;
}) {
  const metadata = readRecordingMetadata(event.recordingMetadata);
  if (
    !event.deviceName &&
    !metadata?.appName &&
    !metadata?.connectedEquipment?.length &&
    !metadata?.barometer
  )
    return null;
  return (
    <div
      className="mb-3 space-y-1 text-xs text-muted-foreground"
      data-recording-metadata
    >
      {event.deviceName && (
        <div>
          {m.recording_device()} · {event.deviceName}
        </div>
      )}
      {metadata?.appName && (
        <div>
          {m.recording_app()} · {metadata.appName}
        </div>
      )}
      {!!metadata?.connectedEquipment?.length && (
        <div>
          {m.recording_equipment()} ·{' '}
          {metadata.connectedEquipment
            .map(({ role, name }) => `${roleLabel(role)}: ${name}`)
            .join(' · ')}
        </div>
      )}
      {metadata?.barometer && <div>{m.recording_barometer()}</div>}
    </div>
  );
}
