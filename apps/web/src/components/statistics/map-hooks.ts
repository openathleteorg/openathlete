import L from 'leaflet';
import { useEffect, useState } from 'react';
import { useMap, useMapEvents } from 'react-leaflet';

/** The current zoom of the map, kept in React */
export function useZoom(): number {
  const map = useMap();
  const [zoom, setZoom] = useState(() => map.getZoom());
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });
  return zoom;
}

/** Keeps a Leaflet layer on the map while mounted, rebuilt when it changes */
export function useLayer(make: () => L.Layer | null, deps: unknown[]) {
  const map = useMap();
  useEffect(() => {
    const layer = make();
    if (!layer) return;
    layer.addTo(map);
    return () => {
      layer.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, ...deps]);
}
