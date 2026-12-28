import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

import { isCapacitor } from './capacitor';

/** A light tap on a selection change. Does nothing in a browser. */
export function hapticTap() {
  if (isCapacitor()) void Haptics.impact({ style: ImpactStyle.Light });
}

/** The tick of a value passing under the finger: a segment, a switch, a chart. */
export function hapticSelection() {
  if (isCapacitor()) void Haptics.selectionChanged();
}

/** Before something is lost: a deletion asked for, a refused action. */
export function hapticWarning() {
  if (isCapacitor()) {
    void Haptics.notification({ type: NotificationType.Warning });
  }
}

/** Confirms an action that finished, such as a pull to refresh. */
export function hapticSuccess() {
  if (isCapacitor()) {
    void Haptics.notification({ type: NotificationType.Success });
  }
}
