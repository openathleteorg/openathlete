import { Profile } from '@garmin/fitsdk';

import {
  type RecordingEquipmentRole,
  type RecordingMetadata,
  readRecordingMetadata,
} from '@openathlete/shared';

import type { RecordingDetails } from './fit-recording-fields';

type Message = Record<string, unknown>;

const apps: Record<string, string> = {
  virtualtraining: 'ROUVY',
  zwift: 'Zwift',
  trainerRoad: 'TrainerRoad',
  mywhoosh: 'MyWhoosh',
};

// Device types are only meaningful within the source protocol declared in FIT.
// ANT-FS is a file transfer protocol and does not describe an equipment role.
const antRoles: Partial<Record<number, RecordingEquipmentRole>> = {
  11: 'power',
  12: 'environment',
  15: 'speed_distance',
  16: 'control',
  17: 'fitness_equipment',
  18: 'blood_pressure',
  19: 'geocache',
  20: 'light_electric_vehicle',
  25: 'environment',
  26: 'racquet',
  27: 'control_hub',
  31: 'muscle_oxygen',
  34: 'shifting',
  35: 'bike_light_main',
  36: 'bike_light_shared',
  38: 'extended_display',
  40: 'bike_radar',
  46: 'bike_aero',
  119: 'weight_scale',
  120: 'heart_rate',
  121: 'speed_cadence',
  122: 'cadence',
  123: 'speed',
  124: 'stride_speed_distance',
};
const bleRoles: Partial<Record<number, RecordingEquipmentRole>> = {
  0: 'gps',
  1: 'heart_rate',
  2: 'power',
  3: 'speed_cadence',
  4: 'speed',
  5: 'cadence',
  6: 'footpod',
  7: 'trainer',
};

function enumName(type: string, value: unknown): string | undefined {
  return typeof value === 'number' ? Profile.types[type]?.[value] : undefined;
}

/** Device names may have a serial appended. Never read identifier fields,
 * and remove identifier-shaped suffixes or explicitly labelled IDs from names.
 */
function safeName(
  value: unknown,
  identifiers: unknown[] = [],
): string | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = value
    .replace(
      /\b(?:serial(?:\s*(?:number|no\.?))?|s\/n|sn|unit\s*id|device\s*id|ant\+?\s*id|bluetooth\s*id)\b\s*[:=#-]?\s*\S+/gi,
      '',
    )
    .replace(/\b(?:[\da-f]{2}[:-]){5}[\da-f]{2}\b/gi, '')
    .replace(/\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/gi, '')
    .split(/[\s_]+/)
    .filter(
      (word) =>
        !/\d{5,}/.test(word) &&
        // Short Bluetooth ids, such as the end of an address: 5A3B, 8C2B5A29
        !/^(?=.*\d)(?=.*[a-f])[\da-f]{4,}$/i.test(word) &&
        !identifiers.some((id) => id != null && String(id) === word),
    )
    .join(' ')
    .replace(/^[-\s]+|[-\s]+$/g, '')
    .slice(0, 64)
    .trim();
  return cleaned && /[\p{L}]/u.test(cleaned) ? cleaned : undefined;
}

function humanize(value: string | undefined): string | undefined {
  return safeName(
    value
      ?.replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/([a-zA-Z])(\d)/g, '$1 $2')
      .replace(/(\d)([A-Z][a-z])/g, '$1 $2')
      .replace(/^./, (letter) => letter.toUpperCase()),
  );
}

function creatorApp(message: Message): string | undefined {
  const manufacturer = enumName('manufacturer', message.manufacturer);
  return manufacturer ? apps[manufacturer] : undefined;
}

function garminModel(message: Message): string | undefined {
  if (message.manufacturer !== 1 && message.garminProduct == null)
    return undefined;
  return enumName('garminProduct', message.garminProduct ?? message.product);
}

/** Only recognized recorder families or a declared local creator with an
 * explicit product name can populate the recording-device field.
 */
function recorderName(
  message: Message,
  localCreator: boolean,
): string | undefined {
  if (creatorApp(message)) return undefined;
  const model = garminModel(message);
  if (
    model &&
    /^(edge|fenix|fr\d|forerunner|epix|marq|instinct|venu|vivoactive|enduro|d2|descent|tactix|approach)/i.test(
      model,
    )
  ) {
    return humanize(model.replace(/^fr(?=\d)/, 'forerunner'));
  }
  return localCreator && !model ? safeName(message.productName) : undefined;
}

function equipmentName(message: Message): string | undefined {
  const model = garminModel(message)?.replace(/SingleByteProductId$/, '');
  // The FIT profile gives the same sensor a short and a full product ID.
  // Normalize the alias and retain the reported manufacturer's model code.
  return (
    safeName(message.productName, [
      message.serialNumber,
      message.antDeviceNumber,
    ]) ??
    (model ? safeName(`Garmin ${model}`) : undefined) ??
    humanize(enumName('manufacturer', message.manufacturer))
  );
}

function equipmentRole(message: Message): RecordingEquipmentRole {
  if (message.sourceType === 1 && typeof message.antplusDeviceType === 'number')
    return antRoles[message.antplusDeviceType] ?? 'unknown';
  if (message.sourceType === 3 && typeof message.bleDeviceType === 'number')
    return bleRoles[message.bleDeviceType] ?? 'unknown';
  return 'unknown';
}

/** Only allowlisted fields and explicit FIT device types reach persistence. */
export function fitRecordingMetadata(
  fileIds: Message[],
  devices: Message[],
  hasBarometerData: boolean,
): RecordingDetails {
  const creators = devices.filter(
    (device) =>
      device.deviceIndex === 0 &&
      (device.sourceType == null || device.sourceType === 5),
  );
  const appNames = new Set(
    [...fileIds, ...creators].flatMap((message) => {
      const appName = creatorApp(message);
      return appName ? [appName] : [];
    }),
  );
  const appName = appNames.size === 1 ? [...appNames][0] : undefined;
  const recorderNames = new Set(
    [
      ...fileIds.map((message) => recorderName(message, false)),
      ...creators.map((message) =>
        recorderName(
          message,
          message.sourceType === 5 && message.deviceType == null,
        ),
      ),
    ].filter((name): name is string => !!name),
  );
  const deviceName =
    appNames.size === 0 && recorderNames.size === 1
      ? [...recorderNames][0]
      : undefined;
  const connectedEquipment: NonNullable<
    RecordingMetadata['connectedEquipment']
  > = [];
  for (const device of devices) {
    if (device.deviceIndex === 0 || device.sourceType === 5) continue;
    if (device.deviceIndex == null && device.sourceType == null) continue;
    const name = equipmentName(device);
    if (!name) continue;
    const role = equipmentRole(device);
    if (
      !connectedEquipment.some(
        (entry) =>
          entry.role === role &&
          entry.name.toLowerCase() === name.toLowerCase(),
      )
    )
      connectedEquipment.push({ role, name });
    if (connectedEquipment.length >= 10) break;
  }
  const barometer =
    hasBarometerData ||
    devices.some(
      (device) => device.sourceType === 5 && device.localDeviceType === 4,
    );
  const recordingMetadata =
    appName || connectedEquipment.length || barometer
      ? readRecordingMetadata({
          version: 1,
          ...(appName ? { appName } : {}),
          ...(connectedEquipment.length ? { connectedEquipment } : {}),
          ...(barometer ? { barometer: true } : {}),
        })
      : null;
  return {
    ...(deviceName ? { deviceName } : {}),
    ...(recordingMetadata ? { recordingMetadata } : {}),
  };
}
