import { BleClient } from '@capacitor-community/bluetooth-le';
import { Capacitor } from '@capacitor/core';
import { useSyncExternalStore } from 'react';

import { trackSensors } from './analytics';
import { DeviceChooser } from './devices/chooser';
import { NativeBluetoothTransport } from './devices/native-bluetooth';
import { SensorHub } from './devices/sensor-hub';
import type { Transport } from './devices/transport';
import { WebBluetoothTransport } from './devices/web-bluetooth';

/** The native apps' device chooser; the browser brings its own */
export const deviceChooser = new DeviceChooser();

/** Bluetooth as this platform has it: the apps' plugin, or the browser's */
export const platformTransport = (): Transport =>
  Capacitor.isNativePlatform()
    ? new NativeBluetoothTransport(BleClient, deviceChooser)
    : new WebBluetoothTransport();

/**
 * One hub for the page's lifetime: the sensors stay connected from the
 * pairing screen to the ride and back, as Bluetooth links belong to the
 * page, not to a component.
 */
export const sensorHub = new SensorHub(platformTransport());
trackSensors(sensorHub);

export function useHub() {
  return useSyncExternalStore(sensorHub.subscribe, sensorHub.getSnapshot);
}

export function useDeviceChooser() {
  return useSyncExternalStore(
    deviceChooser.subscribe,
    deviceChooser.getSnapshot,
  );
}

// Development builds: the native chooser can be opened in a browser, to
// see it without a phone
if (import.meta.env.DEV)
  (window as { __worldChooser?: DeviceChooser }).__worldChooser = deviceChooser;
