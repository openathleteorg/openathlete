import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WorldEvent, trackSensors, trackWorld } from './analytics';
import type { SensorHub, SensorSlot } from './devices/sensor-hub';

const posthog = vi.hoisted(() => ({ __loaded: true, capture: vi.fn() }));
vi.mock('posthog-js', () => ({ default: posthog }));

const slot = (patch: Partial<SensorSlot> = {}): SensorSlot =>
  ({
    status: 'idle',
    name: null,
    protocol: null,
    error: null,
    ...patch,
  }) as SensorSlot;

/** A hub reduced to what the tracking reads */
function fakeHub() {
  let listener = () => {};
  let slots = {
    trainer: slot(),
    power: slot(),
    cadence: slot(),
    heartRate: slot(),
  };
  return {
    hub: {
      getSnapshot: () => ({ slots }),
      subscribe: (next: () => void) => {
        listener = next;
        return () => {};
      },
    } as unknown as SensorHub,
    set(role: keyof typeof slots, patch: Partial<SensorSlot>) {
      slots = { ...slots, [role]: { ...slots[role], ...patch } };
      listener();
    },
  };
}

describe('World analytics', () => {
  beforeEach(() => {
    posthog.capture.mockClear();
    posthog.__loaded = true;
  });

  it('sends nothing while PostHog is not started', () => {
    posthog.__loaded = false;
    trackWorld(WorldEvent.opened, { entry: 'menu' });
    expect(posthog.capture).not.toHaveBeenCalled();
  });

  it('reports a connection, a drop recovered and a link lost', () => {
    const { hub, set } = fakeHub();
    trackSensors(hub);
    set('trainer', { status: 'connecting' });
    set('trainer', { status: 'connected', protocol: 'ftms' as never });
    set('trainer', { status: 'reconnecting' });
    set('trainer', { status: 'connected' });
    set('trainer', { status: 'reconnecting' });
    set('trainer', { status: 'error', error: 'disconnected' });

    expect(posthog.capture.mock.calls).toEqual([
      [
        WorldEvent.sensor_connected,
        {
          role: 'trainer',
          protocol: 'ftms',
          reconnected: false,
          feature: 'world',
        },
      ],
      [
        WorldEvent.sensor_connected,
        {
          role: 'trainer',
          protocol: 'ftms',
          reconnected: true,
          feature: 'world',
        },
      ],
      [
        WorldEvent.sensor_failed,
        { role: 'trainer', reason: 'lost', protocol: 'ftms', feature: 'world' },
      ],
    ]);
  });
});
