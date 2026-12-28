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
    case 'fitness_equipment':
      return m.recording_role_fitness_equipment();
    case 'speed_distance':
      return m.recording_role_speed_distance();
    case 'environment':
      return m.recording_role_environment();
    case 'control':
      return m.recording_role_control();
    case 'blood_pressure':
      return m.recording_role_blood_pressure();
    case 'geocache':
      return m.recording_role_geocache();
    case 'light_electric_vehicle':
      return m.recording_role_light_electric_vehicle();
    case 'racquet':
      return m.recording_role_racquet();
    case 'control_hub':
      return m.recording_role_control_hub();
    case 'muscle_oxygen':
      return m.recording_role_muscle_oxygen();
    case 'shifting':
      return m.recording_role_shifting();
    case 'bike_light_main':
      return m.recording_role_bike_light_main();
    case 'bike_light_shared':
      return m.recording_role_bike_light_shared();
    case 'extended_display':
      return m.recording_role_extended_display();
    case 'bike_radar':
      return m.recording_role_bike_radar();
    case 'bike_aero':
      return m.recording_role_bike_aero();
    case 'weight_scale':
      return m.recording_role_weight_scale();
    case 'stride_speed_distance':
      return m.recording_role_stride_speed_distance();
    case 'gps':
      return m.recording_role_gps();
    case 'footpod':
      return m.recording_role_footpod();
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
      className="mt-3 space-y-1 text-xs text-muted-foreground"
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
