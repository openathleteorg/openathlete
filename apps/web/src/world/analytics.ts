import posthog from 'posthog-js';

import type { SensorHub, SensorSlot } from './devices/sensor-hub';
import type { SensorRole } from './devices/transport';

/**
 * World's product analytics, all prefixed `world_` (the "OpenAthlete World"
 * dashboard in PostHog reads them). Like the rest of the app's events they
 * go only once PostHog is started, after consent and on the hosted
 * instance (`utils/analytics.ts`): self-hosted builds send nothing.
 * Categories, counts and rounded numbers only, never a name.
 */
export const WorldEvent = {
  /** A door to World clicked: the sidebar, today's card, a portal */
  entry_clicked: 'world_entry_clicked',
  /** World opened, from a session or from the menu */
  opened: 'world_opened',
  route_selected: 'world_route_selected',
  sensor_connected: 'world_sensor_connected',
  /** A connection refused, or a link lost for good after its retries */
  sensor_failed: 'world_sensor_failed',
  ride_started: 'world_ride_started',
  ride_ended: 'world_ride_ended',
  ride_saved: 'world_ride_saved',
  ride_save_failed: 'world_ride_save_failed',
  ride_discarded: 'world_ride_discarded',
  /** A ride lost with the tab, offered back: resumed, saved or let go */
  ride_recovered: 'world_ride_recovered',
  rider_editor_opened: 'world_rider_editor_opened',
  item_bought: 'world_item_bought',
  panel_opened: 'world_panel_opened',
  /** The 3D gave up on the device: the visit goes on without it */
  view_lost: 'world_3d_lost',
} as const;

type Properties = Record<string, string | number | boolean | null>;

export function trackWorld(
  event: (typeof WorldEvent)[keyof typeof WorldEvent],
  properties: Properties = {},
) {
  if (!posthog.__loaded) return;
  posthog.capture(event, { ...properties, feature: 'world' });
}

/**
 * Each sensor's connections and failures, read off the hub's state rather
 * than from inside it: the hub stays free of reporting.
 */
export function trackSensors(hub: SensorHub) {
  let previous = hub.getSnapshot().slots;
  return hub.subscribe(() => {
    const slots = hub.getSnapshot().slots;
    for (const role of Object.keys(slots) as SensorRole[]) {
      const before: SensorSlot = previous[role];
      const now: SensorSlot = slots[role];
      if (now.status === before.status) continue;
      if (now.status === 'connected')
        trackWorld(WorldEvent.sensor_connected, {
          role,
          protocol: now.protocol,
          // Back on its own after a drop, or newly paired
          reconnected: before.status === 'reconnecting',
        });
      else if (now.status === 'error')
        trackWorld(WorldEvent.sensor_failed, {
          role,
          reason: now.error === 'disconnected' ? 'lost' : 'connect',
          protocol: before.protocol,
        });
    }
    previous = slots;
  });
}
