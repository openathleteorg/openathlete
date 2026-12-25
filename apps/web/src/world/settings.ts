import { useSyncExternalStore } from 'react';
import { z } from 'zod';

import { DEFAULT_LOOK, JERSEY_COLOURS, lookSchema } from './rider/look';

/**
 * The rider's World settings, kept on this device: they describe a setup
 * (a trainer, a screen, a bike), not the athlete.
 */

/** `flat`: no 3D at all, the ride followed on a map and a profile */
export const QUALITIES = ['flat', 'eco', 'standard', 'high'] as const;
export type Quality = (typeof QUALITIES)[number];

const settingsSchema = z.object({
  /** Share of the road's grade the trainer makes felt, 0 to 1 */
  trainerDifficulty: z.number().min(0).max(1).catch(0.5),
  bikeMassKg: z.number().min(5).max(20).catch(8),
  /** null until the first ride picks one from the device */
  quality: z.enum(QUALITIES).nullable().catch(null),
  /** Chosen by the rider: never changed for them */
  qualityChosen: z.boolean().catch(false),
  /** The rider and their bike, as chosen in the editor */
  look: lookSchema.catch(DEFAULT_LOOK),
  sounds: z.boolean().catch(false),
  /** The sounds' loudness, 0 to 1: the ambience and the moments alike */
  volume: z.number().min(0).max(1).catch(0.8),
  minimalHud: z.boolean().catch(false),
  /** Ride with the others on the same route, and be seen by them */
  rideWithOthers: z.boolean().catch(true),
  /** The light of the ride: the sun's place in the sky */
  light: z.enum(['morning', 'afternoon', 'evening']).catch('afternoon'),
  /**
   * Send each saved ride to Strava too, as Zwift does: on unless turned off
   * on the summary. Renamed from `strava`, which was off by default.
   */
  sendToStrava: z.boolean().catch(true),
  /** The island route ridden, as chosen in the hub */
  routeId: z.string().max(40).catch('island-tour'),
});

export type WorldSettings = z.infer<typeof settingsSchema>;

const STORAGE_KEY = 'openathlete.world.settings';
const DEFAULTS = settingsSchema.parse({});

function load(): WorldSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const stored = JSON.parse(raw) as Record<string, unknown>;
    // Before the editor, only the jersey's colour was kept, as '#rrggbb'
    if (!stored.look && typeof stored.jersey === 'string') {
      const jersey = Number.parseInt(stored.jersey.slice(1), 16);
      if ((JERSEY_COLOURS as readonly number[]).includes(jersey))
        stored.look = { ...DEFAULT_LOOK, jersey };
    }
    return settingsSchema.parse(stored);
  } catch {
    return DEFAULTS;
  }
}

let current: WorldSettings | null = null;
const listeners = new Set<() => void>();

export function getSettings(): WorldSettings {
  current ??= load();
  return current;
}

export function updateSettings(change: Partial<WorldSettings>) {
  current = { ...getSettings(), ...change };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Private mode or full storage: the setting holds for this visit
  }
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useSettings(): WorldSettings {
  return useSyncExternalStore(subscribe, getSettings);
}

/** Drawn by the processor, for want of a graphics card or its driver */
const NO_GPU = /swiftshader|llvmpipe|softpipe|basic render|software/i;
/** Chips a few times slower than a recent laptop's */
const SMALL_GPU =
  /intel(?!.*\b(arc|iris|xe)\b)|mali|adreno|powervr|geforce (gt )?\d{3}m?\b|radeon (hd|r[2-7])\b/i;

/** What draws here, as the browser tells it; null without WebGL 2 */
function gpuName(): string | null {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return null;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return String(name);
}

/**
 * A first guess at the quality from the device: a phone or a small GPU
 * gets Eco, a computer without one the ride without 3D. The rider can
 * change it in the settings.
 */
export function defaultQuality(gpu = gpuName()): Quality {
  if (gpu === null || NO_GPU.test(gpu)) return 'flat';
  if (SMALL_GPU.test(gpu)) return 'eco';
  const cores = navigator.hardwareConcurrency ?? 4;
  const coarse = matchMedia('(pointer: coarse)').matches;
  return coarse || cores <= 4 ? 'eco' : 'standard';
}

export type Light = WorldSettings['light'];

/** The sun for each light: azimuth from the north and elevation, rad */
export const SUN: Record<Light, { azimuth: number; elevation: number }> = {
  morning: { azimuth: 1.75, elevation: 0.42 },
  afternoon: { azimuth: 3.6, elevation: 0.85 },
  evening: { azimuth: 4.4, elevation: 0.17 },
};
