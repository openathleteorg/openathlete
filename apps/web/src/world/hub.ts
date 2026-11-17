import { useSyncExternalStore } from 'react';

import { SensorHub } from './devices/sensor-hub';
import { WebBluetoothTransport } from './devices/web-bluetooth';

/**
 * One hub for the page's lifetime: the sensors stay connected from the
 * pairing screen to the ride and back, as Web Bluetooth links belong to the
 * page, not to a component.
 */
export const sensorHub = new SensorHub(new WebBluetoothTransport());

export function useHub() {
  return useSyncExternalStore(sensorHub.subscribe, sensorHub.getSnapshot);
}
