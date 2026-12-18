import { freeOrientation, holdPortrait } from '@/utils/orientation';
import { KeepAwake } from '@capacitor-community/keep-awake';
import { Capacitor } from '@capacitor/core';
import { useEffect } from 'react';

/**
 * Keeps the screen on while `active`: a ride is an hour of pedalling
 * without touching the phone or the keyboard. The apps through their
 * plugin, browsers through the Screen Wake Lock API, taken again when the
 * page comes back (the browser lets it go when the tab hides).
 */
export function useKeepAwake(active: boolean) {
  useEffect(() => {
    if (!active) return;
    if (Capacitor.isNativePlatform()) {
      KeepAwake.keepAwake().catch(() => undefined);
      return () => {
        KeepAwake.allowSleep().catch(() => undefined);
      };
    }
    if (!('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let gone = false;
    const take = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock
        .request('screen')
        .then((sentinel) => {
          if (gone) void sentinel.release();
          else lock = sentinel;
        })
        .catch(() => undefined);
    };
    take();
    document.addEventListener('visibilitychange', take);
    return () => {
      gone = true;
      document.removeEventListener('visibilitychange', take);
      void lock?.release();
    };
  }, [active]);
}

/** World turns with the phone; the rest of the iPhone app stays upright */
export function useFreeOrientation() {
  useEffect(() => {
    freeOrientation();
    return holdPortrait;
  }, []);
}
