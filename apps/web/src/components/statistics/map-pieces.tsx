import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { cn } from '@/utils/shadcn';
import L from 'leaflet';
import { useMemo } from 'react';
import { Marker, TileLayer, useMap } from 'react-leaflet';

import { Card, CardContent } from '../ui/card';
import {
  BASE_MAP_LABELS,
  BASE_MAP_LAYERS,
  BaseMap,
  PALETTES,
  PALETTE_COLOURS,
  PALETTE_LABELS,
  Palette,
  availableBaseMaps,
  setMapAppearance,
  useMapAppearance,
} from './map-appearance';
import { useZoom } from './map-hooks';

/** Instead of a map, while the athlete's history is read for the first time */
export function MapPreparing({ pending }: { pending: number }) {
  return (
    <Card data-map-preparing className="py-0">
      <CardContent
        role="status"
        className="flex min-h-40 flex-col items-center justify-center gap-1 p-6 text-center"
      >
        <p className="font-medium">{m.maps_preparing_title()}</p>
        <p className="text-sm text-muted-foreground">
          {m.maps_preparing_body({
            count: new Intl.NumberFormat(getLocale()).format(pending),
          })}
        </p>
      </CardContent>
    </Card>
  );
}

/** The map under the heatmap or tile explorer, as chosen on the device */
export function BaseMapLayer({ base }: { base: BaseMap }) {
  const layer = BASE_MAP_LAYERS[base];
  return (
    <TileLayer
      // A new layer per base: Leaflet does not swap a layer's URL and class
      key={base}
      url={layer.url}
      attribution={layer.attribution}
      className={layer.className}
      maxZoom={layer.maxZoom}
    />
  );
}

/** Colour and base map, above the map; the choice applies to both maps */
export function MapStyleControls() {
  const { palette, base } = useMapAppearance();
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-3">
      <div
        role="radiogroup"
        aria-label={m.map_palette_label()}
        className="flex items-center gap-1"
      >
        {PALETTES.map((option: Palette) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={palette === option}
            aria-label={PALETTE_LABELS[option]()}
            title={PALETTE_LABELS[option]()}
            onClick={() => setMapAppearance({ palette: option })}
            className={cn(
              'flex size-11 items-center justify-center rounded-full outline-none md:size-9',
              'focus-visible:ring-ring/50 focus-visible:ring-[3px]',
            )}
          >
            <span
              className={cn(
                'size-5 rounded-full border-2 transition-transform',
                palette === option
                  ? 'scale-110 border-foreground'
                  : 'border-transparent',
              )}
              style={{ background: PALETTE_COLOURS[option].swatch }}
            />
          </button>
        ))}
      </div>
      <div
        role="radiogroup"
        aria-label={m.map_base_label()}
        className="flex rounded-md border p-0.5"
      >
        {availableBaseMaps().map((option) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={base === option}
            onClick={() => setMapAppearance({ base: option })}
            className={cn(
              'min-h-11 rounded-sm px-3 text-xs font-medium transition-colors outline-none md:min-h-9',
              'focus-visible:ring-ring/50 focus-visible:ring-[3px]',
              base === option
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {BASE_MAP_LABELS[option]()}
          </button>
        ))}
      </div>
    </div>
  );
}

export interface WeightedPoint {
  lat: number;
  lng: number;
  weight: number;
}

/** Circles are this many pixels apart at least, at the zoom shown */
const CELL_PX = 72;

/**
 * Zoomed out, numbers in circles rather than lines or tiles, as Strava's
 * personal heatmap does: the points grouped on a grid of the screen, each
 * circle as large as its share. A click zooms to where it is.
 */
export function ClusterCircles({
  points,
  colour,
  zoomTo,
}: {
  points: WeightedPoint[];
  colour: string;
  /** The zoom a click goes to: the first one without circles */
  zoomTo: number;
}) {
  const map = useMap();
  const zoom = useZoom();
  const number = useMemo(
    () => new Intl.NumberFormat(getLocale(), { notation: 'compact' }),
    [],
  );
  const clusters = useMemo(() => {
    const cells = new Map<
      string,
      { lat: number; lng: number; weight: number }
    >();
    for (const point of points) {
      const { x, y } = map.project([point.lat, point.lng], zoom);
      const key = `${Math.floor(x / CELL_PX)}:${Math.floor(y / CELL_PX)}`;
      const cell = cells.get(key);
      if (cell) {
        // The centre of the cell's points, weighted
        const total = cell.weight + point.weight;
        cell.lat += ((point.lat - cell.lat) * point.weight) / total;
        cell.lng += ((point.lng - cell.lng) * point.weight) / total;
        cell.weight = total;
      } else {
        cells.set(key, { ...point });
      }
    }
    return [...cells.values()];
  }, [map, points, zoom]);
  const most = Math.max(1, ...clusters.map(({ weight }) => weight));

  return (
    <>
      {clusters.map((cluster) => {
        const size = Math.round(24 + 30 * Math.sqrt(cluster.weight / most));
        const icon = L.divIcon({
          className: '',
          iconSize: [size, size],
          html: `<div style="width:${size}px;height:${size}px;background:${colour};opacity:0.85;border:2px solid rgba(255,255,255,0.85);border-radius:9999px;display:flex;align-items:center;justify-content:center;color:#fff;font:600 ${size > 36 ? 13 : 11}px system-ui,sans-serif;box-shadow:0 1px 4px rgba(0,0,0,0.4)">${number.format(cluster.weight)}</div>`,
        });
        return (
          <Marker
            key={`${cluster.lat}:${cluster.lng}`}
            position={[cluster.lat, cluster.lng]}
            icon={icon}
            title={m.map_cluster_zoom()}
            eventHandlers={{
              click: () => map.setView([cluster.lat, cluster.lng], zoomTo),
            }}
          />
        );
      })}
    </>
  );
}
