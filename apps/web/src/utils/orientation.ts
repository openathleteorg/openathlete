import { ScreenOrientation } from '@capacitor/screen-orientation';

import { isIOS } from './capacitor';

/**
 * The iPhone app is drawn for portrait, but World rides better across the
 * phone: Info.plist allows every orientation, and the app holds portrait
 * everywhere else. iPads and Android turn freely, as before.
 */
const held = () =>
  isIOS() && Math.min(window.screen.width, window.screen.height) < 600;

export function holdPortrait() {
  if (!held()) return;
  ScreenOrientation.lock({ orientation: 'portrait' }).catch(() => undefined);
}

export function freeOrientation() {
  if (!held()) return;
  ScreenOrientation.unlock().catch(() => undefined);
}
