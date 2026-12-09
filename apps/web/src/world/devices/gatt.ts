/**
 * GATT services and characteristics OpenAthlete World speaks. Standard ones
 * are the 16-bit numbers of the Bluetooth SIG Assigned Numbers document
 * (section 3.4 and 3.8), expanded by Web Bluetooth to the base UUID.
 */

const sig = (short: number) =>
  `0000${short.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`;

export const SERVICE = {
  /** Fitness Machine Service 1.0 (FTMS): smart trainers since about 2019 */
  FITNESS_MACHINE: sig(0x1826),
  /** Cycling Power Service 1.1: power meters, and trainers next to FTMS */
  CYCLING_POWER: sig(0x1818),
  /** Cycling Speed and Cadence Service 1.0 */
  CYCLING_SPEED_CADENCE: sig(0x1816),
  /** Heart Rate Service 1.0 */
  HEART_RATE: sig(0x180d),
  BATTERY: sig(0x180f),
  DEVICE_INFORMATION: sig(0x180a),
} as const;

export const CHARACTERISTIC = {
  FTMS_FEATURE: sig(0x2acc),
  FTMS_INDOOR_BIKE_DATA: sig(0x2ad2),
  FTMS_TRAINING_STATUS: sig(0x2ad3),
  FTMS_SUPPORTED_RESISTANCE_RANGE: sig(0x2ad6),
  FTMS_SUPPORTED_POWER_RANGE: sig(0x2ad8),
  FTMS_CONTROL_POINT: sig(0x2ad9),
  FTMS_STATUS: sig(0x2ada),
  CYCLING_POWER_MEASUREMENT: sig(0x2a63),
  CYCLING_POWER_FEATURE: sig(0x2a65),
  CSC_MEASUREMENT: sig(0x2a5b),
  HEART_RATE_MEASUREMENT: sig(0x2a37),
  BATTERY_LEVEL: sig(0x2a19),
  MANUFACTURER_NAME: sig(0x2a29),
  MODEL_NUMBER: sig(0x2a24),
  FIRMWARE_REVISION: sig(0x2a26),
} as const;

/**
 * Proprietary services, listed so the browser lets us reach them
 * (Web Bluetooth only exposes services named in `optionalServices`).
 */
export const PROPRIETARY = {
  /** Tacx FE-C over BLE: ANT+ FE-C pages through a Nordic UART-like service */
  TACX_FEC: '6e40fec1-b5a3-f393-e0a9-e50e24dcca9e',
  /** The trainer's pages, notified */
  TACX_FEC_NOTIFY: '6e40fec2-b5a3-f393-e0a9-e50e24dcca9e',
  /** Commands, written */
  TACX_FEC_WRITE: '6e40fec3-b5a3-f393-e0a9-e50e24dcca9e',
  /** Wahoo trainer control, a characteristic inside Cycling Power */
  WAHOO_TRAINER: 'a026e005-0a7d-4ab3-97fa-f1500f9feb8b',
} as const;

export const ALL_OPTIONAL_SERVICES: BluetoothServiceUUID[] = [
  SERVICE.FITNESS_MACHINE,
  SERVICE.CYCLING_POWER,
  SERVICE.CYCLING_SPEED_CADENCE,
  SERVICE.HEART_RATE,
  SERVICE.BATTERY,
  SERVICE.DEVICE_INFORMATION,
  PROPRIETARY.TACX_FEC,
];
