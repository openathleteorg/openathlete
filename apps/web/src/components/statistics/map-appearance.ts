import { m } from '@/paraglide/messages';
import { MAP_APPEARANCE } from '@/utils/local-storage';
import { useSyncExternalStore } from 'react';

/**
 * How the heatmap and the tile explorer look: the colour of what is drawn
 * and the map under it. Kept on the device, as the navigation is.
 *
 * The colours are Strava's personal heatmap choices (orange, red, blue,
 * purple, grey); the dark grey base map is the default, on which bright
 * lines and shaded tiles read best.
 */

export const PALETTES = ['orange', 'red', 'blue', 'purple', 'grey'] as const;
export type Palette = (typeof PALETTES)[number];

export const BASE_MAPS = ['dark', 'light', 'satellite'] as const;
export type BaseMap = (typeof BASE_MAPS)[number];

/**
 * The base maps of this build. The satellite images come from Esri, a host
 * the build has to allow: without VITE_SATELLITE_MAP=true nothing asks it.
 */
export function availableBaseMaps(): BaseMap[] {
  return BASE_MAPS.filter(
    (base) =>
      base !== 'satellite' || import.meta.env.VITE_SATELLITE_MAP === 'true',
  );
}

export interface MapAppearance {
  palette: Palette;
  base: BaseMap;
}

export const DEFAULT_APPEARANCE: MapAppearance = {
  palette: 'orange',
  base: 'dark',
};

type Rgb = [number, number, number];

interface PaletteColours {
  /** The heat from one line (first stop) to many (last), darkest first */
  heat: Rgb[];
  /** The swatch in the picker */
  swatch: string;
  /** Tile explorer: visited tiles, the cluster, the largest square */
  visited: string;
  cluster: string;
  square: string;
  /** New tiles, in a colour the palette does not use, to stand out */
  fresh: string;
}

export const PALETTE_COLOURS: Record<Palette, PaletteColours> = {
  orange: {
    heat: [
      [122, 38, 0],
      [252, 82, 0],
      [255, 186, 120],
      [255, 247, 235],
    ],
    swatch: '#fc5200',
    visited: 'rgba(252, 82, 0, 0.3)',
    cluster: 'rgba(252, 82, 0, 0.55)',
    square: '#ffb27a',
    fresh: 'rgba(34, 211, 238, 0.7)',
  },
  red: {
    heat: [
      [110, 10, 20],
      [230, 30, 50],
      [255, 150, 150],
      [255, 240, 240],
    ],
    swatch: '#e61e32',
    visited: 'rgba(230, 30, 50, 0.3)',
    cluster: 'rgba(230, 30, 50, 0.55)',
    square: '#ff9a9a',
    fresh: 'rgba(34, 211, 238, 0.7)',
  },
  blue: {
    heat: [
      [10, 40, 120],
      [37, 99, 235],
      [140, 190, 255],
      [235, 245, 255],
    ],
    swatch: '#2563eb',
    visited: 'rgba(37, 99, 235, 0.3)',
    cluster: 'rgba(37, 99, 235, 0.55)',
    square: '#93c5fd',
    fresh: 'rgba(249, 115, 22, 0.7)',
  },
  purple: {
    heat: [
      [60, 20, 110],
      [147, 51, 234],
      [210, 160, 255],
      [248, 240, 255],
    ],
    swatch: '#9333ea',
    visited: 'rgba(147, 51, 234, 0.3)',
    cluster: 'rgba(147, 51, 234, 0.55)',
    square: '#d8b4fe',
    fresh: 'rgba(250, 204, 21, 0.75)',
  },
  grey: {
    heat: [
      [70, 70, 70],
      [150, 150, 150],
      [215, 215, 215],
      [255, 255, 255],
    ],
    swatch: '#9ca3af',
    visited: 'rgba(160, 160, 160, 0.3)',
    cluster: 'rgba(200, 200, 200, 0.5)',
    square: '#f5f5f5',
    fresh: 'rgba(249, 115, 22, 0.7)',
  },
};

export const PALETTE_LABELS: Record<Palette, () => string> = {
  orange: m.map_palette_orange,
  red: m.map_palette_red,
  blue: m.map_palette_blue,
  purple: m.map_palette_purple,
  grey: m.map_palette_grey,
};

export const BASE_MAP_LABELS: Record<BaseMap, () => string> = {
  dark: m.map_base_dark,
  light: m.map_base_light,
  satellite: m.map_base_satellite,
};

interface BaseMapLayer {
  url: string;
  attribution: string;
  /** Classes of the tile pane: the dark and light maps are OSM's, greyed */
  className?: string;
  maxZoom: number;
}

const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

export const BASE_MAP_LAYERS: Record<BaseMap, BaseMapLayer> = {
  dark: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: OSM_ATTRIBUTION,
    className: 'map-base-dark',
    maxZoom: 19,
  },
  light: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: OSM_ATTRIBUTION,
    className: 'map-base-light',
    maxZoom: 19,
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution:
      'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    className: 'map-base-satellite',
    maxZoom: 18,
  },
};

const listeners = new Set<() => void>();
// Where storage is refused, the choice lasts until the page reloads
let unsaved: MapAppearance | undefined;
// useSyncExternalStore wants the same object while nothing changed
let cached: { raw: string | null; value: MapAppearance } | undefined;

function parse(raw: string | null): MapAppearance {
  try {
    const value = raw ? (JSON.parse(raw) as Partial<MapAppearance>) : {};
    return {
      palette: PALETTES.includes(value.palette as Palette)
        ? (value.palette as Palette)
        : DEFAULT_APPEARANCE.palette,
      base: availableBaseMaps().includes(value.base as BaseMap)
        ? (value.base as BaseMap)
        : DEFAULT_APPEARANCE.base,
    };
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

function read(): MapAppearance {
  let raw: string | null;
  try {
    raw = localStorage.getItem(MAP_APPEARANCE);
  } catch {
    return unsaved ?? DEFAULT_APPEARANCE;
  }
  if (cached?.raw !== raw) cached = { raw, value: parse(raw) };
  return cached.value;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === MAP_APPEARANCE) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function setMapAppearance(change: Partial<MapAppearance>) {
  const next = { ...read(), ...change };
  try {
    localStorage.setItem(MAP_APPEARANCE, JSON.stringify(next));
  } catch {
    unsaved = next;
  }
  listeners.forEach((listener) => listener());
}

export function useMapAppearance(): MapAppearance {
  return useSyncExternalStore(subscribe, read, () => DEFAULT_APPEARANCE);
}

/**
 * The colour of each heat level, 0 to 255, as RGBA. On the dark and
 * satellite maps the heat goes from dark to nearly white; on the light map,
 * where white would vanish, from pale to deep.
 */
export function heatRamp(palette: Palette, base: BaseMap): Uint8ClampedArray {
  const heat = PALETTE_COLOURS[palette].heat;
  const stops: Rgb[] =
    base === 'light'
      ? [
          heat[2],
          heat[1],
          heat[0],
          heat[0].map((channel) => Math.round(channel * 0.6)) as Rgb,
        ]
      : heat;
  const ramp = new Uint8ClampedArray(256 * 4);
  for (let level = 1; level < 256; level++) {
    const t = level / 255;
    const position = t * (stops.length - 1);
    const index = Math.min(stops.length - 2, Math.floor(position));
    const share = position - index;
    for (let channel = 0; channel < 3; channel++) {
      ramp[level * 4 + channel] =
        stops[index][channel] +
        (stops[index + 1][channel] - stops[index][channel]) * share;
    }
    ramp[level * 4 + 3] = 255;
  }
  return ramp;
}
