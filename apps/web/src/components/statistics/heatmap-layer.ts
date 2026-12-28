import L from 'leaflet';

import { decodeTrack } from '@openathlete/shared';

import { BaseMap, Palette, heatRamp } from './map-appearance';

/**
 * The heatmap drawn on the map's own tiles, as Strava does: on each tile,
 * every recording adds its line to a count, and the count picks a colour,
 * brighter where more recordings went.
 *
 * The count lives in the red channel of the tile while drawing: the lines go
 * on with the "lighter" blend, which adds, each in the same faint grey. A
 * recording crossing itself is one path stroked once: it counts once.
 */

/** What one recording adds to the red channel: up to 85 recordings apart */
const STEP = 3;
/** From this many recordings on, a line is as bright as it gets */
const BRIGHTEST = 40;
/** The colour level of a line drawn once, out of 255: dim, but visible */
const FIRST_LEVEL = 40;

export interface HeatTrack {
  /** Its place in the list the map was given */
  index: number;
  /** Bounds in world units (0 to 1 across the projected world) */
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Lines as x, y pairs in world units */
  lines: Float64Array[];
}

/** Web Mercator, the projection of the map's tiles, in world units */
export function worldPoint(lat: number, lng: number): [number, number] {
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = (clamped * Math.PI) / 180;
  return [
    (lng + 180) / 360,
    (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2,
  ];
}

export function worldToLatLng(x: number, y: number): L.LatLng {
  const n = Math.PI - 2 * Math.PI * y;
  return L.latLng(
    (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))),
    x * 360 - 180,
  );
}

/** The encoded lines of the API, projected once for every redraw */
export function prepareTracks(tracks: string[]): HeatTrack[] {
  return tracks.flatMap((track, index) => {
    const lines = decodeTrack(track).map((line) => {
      const flat = new Float64Array(line.length * 2);
      line.forEach(([lat, lng], i) => {
        const [x, y] = worldPoint(lat, lng);
        flat[i * 2] = x;
        flat[i * 2 + 1] = y;
      });
      return flat;
    });
    if (!lines.length) return [];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const line of lines) {
      for (let i = 0; i < line.length; i += 2) {
        minX = Math.min(minX, line[i]);
        maxX = Math.max(maxX, line[i]);
        minY = Math.min(minY, line[i + 1]);
        maxY = Math.max(maxY, line[i + 1]);
      }
    }
    return [{ index, minX, minY, maxX, maxY, lines }];
  });
}

/** Thin lines zoomed out, as wide as a path zoomed in */
export function lineWidth(zoom: number): number {
  if (zoom <= 10) return 1;
  if (zoom <= 13) return 1.5;
  if (zoom <= 15) return 2;
  return 3;
}

export class HeatmapLayer extends L.GridLayer {
  private readonly ramp: Uint8ClampedArray;

  constructor(
    private readonly tracks: HeatTrack[],
    palette: Palette,
    base: BaseMap,
  ) {
    super({ updateWhenZooming: false, className: 'heatmap-layer' });
    this.ramp = heatRamp(palette, base);
  }

  override createTile(coords: L.Coords): HTMLElement {
    const canvas = document.createElement('canvas');
    const size = this.getTileSize().x;
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return canvas;

    const tiles = 2 ** coords.z;
    const scale = size * tiles;
    // Panned past the date line, the same tiles come round again
    const column = ((coords.x % tiles) + tiles) % tiles;
    const left = column * size;
    const top = coords.y * size;
    const width = lineWidth(coords.z);
    const margin = (width + 1) / scale;
    const west = left / scale - margin;
    const east = (left + size) / scale + margin;
    const north = top / scale - margin;
    const south = (top + size) / scale + margin;

    context.globalCompositeOperation = 'lighter';
    context.strokeStyle = `rgb(${STEP}, ${STEP}, ${STEP})`;
    context.lineWidth = width;
    context.lineJoin = 'round';
    context.lineCap = 'round';
    let drawn = false;
    for (const track of this.tracks) {
      if (
        track.maxX < west ||
        track.minX > east ||
        track.maxY < north ||
        track.minY > south
      ) {
        continue;
      }
      context.beginPath();
      for (const line of track.lines) {
        context.moveTo(line[0] * scale - left, line[1] * scale - top);
        for (let i = 2; i < line.length; i += 2) {
          context.lineTo(line[i] * scale - left, line[i + 1] * scale - top);
        }
      }
      context.stroke();
      drawn = true;
    }
    if (!drawn) return canvas;

    const image = context.getImageData(0, 0, size, size);
    const pixels = image.data;
    const span = Math.log(BRIGHTEST);
    for (let i = 0; i < pixels.length; i += 4) {
      const red = pixels[i];
      if (red === 0) continue;
      const count = red / STEP;
      const level =
        count <= 1
          ? FIRST_LEVEL
          : Math.round(
              FIRST_LEVEL +
                (255 - FIRST_LEVEL) * Math.min(1, Math.log(count) / span),
            );
      pixels[i] = this.ramp[level * 4];
      pixels[i + 1] = this.ramp[level * 4 + 1];
      pixels[i + 2] = this.ramp[level * 4 + 2];
      // The antialiased edge of a single line: partly transparent
      pixels[i + 3] = Math.round(255 * Math.min(1, count));
    }
    context.putImageData(image, 0, 0);
    return canvas;
  }
}

/** Squared distance from a point to a segment, in world units */
function distance2(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const length2 = dx * dx + dy * dy;
  const t =
    length2 === 0
      ? 0
      : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length2));
  const x = ax + t * dx - px;
  const y = ay + t * dy - py;
  return x * x + y * y;
}

/** The recordings whose line passes within a few pixels of a point */
export function tracksNear(
  tracks: HeatTrack[],
  lat: number,
  lng: number,
  zoom: number,
  pixels = 6,
): number[] {
  const [px, py] = worldPoint(lat, lng);
  const tolerance = pixels / (256 * 2 ** zoom);
  const tolerance2 = tolerance * tolerance;
  const found: number[] = [];
  for (const track of tracks) {
    if (
      px < track.minX - tolerance ||
      px > track.maxX + tolerance ||
      py < track.minY - tolerance ||
      py > track.maxY + tolerance
    ) {
      continue;
    }
    const near = track.lines.some((line) => {
      for (let i = 2; i < line.length; i += 2) {
        if (
          distance2(px, py, line[i - 2], line[i - 1], line[i], line[i + 1]) <=
          tolerance2
        ) {
          return true;
        }
      }
      return false;
    });
    if (near) found.push(track.index);
  }
  return found;
}

/**
 * Where to open the map: around the recordings that started in the busiest
 * area, about 300 km wide, rather than across every trip abroad.
 */
export function busiestBounds(tracks: HeatTrack[]): L.LatLngBounds | null {
  if (!tracks.length) return null;
  const CELLS = 128;
  const groups = new Map<number, HeatTrack[]>();
  for (const track of tracks) {
    const key =
      Math.floor(track.lines[0][0] * CELLS) * CELLS +
      Math.floor(track.lines[0][1] * CELLS);
    const group = groups.get(key);
    if (group) group.push(track);
    else groups.set(key, [track]);
  }
  const busiest = [...groups.values()].reduce((a, b) =>
    b.length > a.length ? b : a,
  );
  const minX = Math.min(...busiest.map((t) => t.minX));
  const maxX = Math.max(...busiest.map((t) => t.maxX));
  const minY = Math.min(...busiest.map((t) => t.minY));
  const maxY = Math.max(...busiest.map((t) => t.maxY));
  return L.latLngBounds(worldToLatLng(minX, maxY), worldToLatLng(maxX, minY));
}
