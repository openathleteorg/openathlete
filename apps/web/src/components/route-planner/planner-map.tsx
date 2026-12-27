import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import { LatLng, LatLngBounds, type LeafletMouseEvent, divIcon } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useMemo } from 'react';
import {
  AttributionControl,
  CircleMarker,
  MapContainer,
  Marker,
  Polyline,
  TileLayer,
  useMap,
  useMapEvents,
} from 'react-leaflet';

import type {
  PlannedRouteDto,
  RoutePoint,
  RoutePosition,
} from '@openathlete/shared';

import {
  END_ID,
  type PlannerPoint,
  START_ID,
  nearestOnLine,
} from './planner-state';
import { SURFACE_STYLES } from './surfaces';

/** Europe, until there is a start */
const FALLBACK = { center: [48, 10] as [number, number], zoom: 5 };
/** Pixels a click may be off the route and still mean it */
const CLICK_TOLERANCE = 12;
const START_ZOOM = 14;

const latLng = ([lat, lon]: RoutePoint | RoutePosition) => new LatLng(lat, lon);
/** Panned around the world, a map counts past 180 degrees */
const position = (at: LatLng): RoutePosition => {
  const { lat, lng } = at.wrap();
  return [Math.max(-90, Math.min(90, lat)), lng];
};

type Props = {
  className?: string;
  points: PlannerPoint[];
  route: PlannedRouteDto | null;
  /** The route no longer goes through the points shown */
  stale: boolean;
  /** Where to look; a new object looks there again */
  focus: { at: RoutePosition } | null;
  /** Index in the route's points, from the elevation profile */
  hovered: number | null;
  disabled: boolean;
  onClick: (at: RoutePosition) => void;
  onRouteClick: (at: RoutePosition, routeIndex: number) => void;
  onMove: (id: number, at: RoutePosition) => void;
};

/** The map a route is planned on: click to add points, drag to move them */
export function PlannerMap({
  className,
  points,
  route,
  stale,
  focus,
  hovered,
  disabled,
  onClick,
  onRouteClick,
  onMove,
}: Props) {
  return (
    <MapContainer
      {...FALLBACK}
      className={cn('isolate', className)}
      zoomAnimation={false}
      attributionControl={false}
    >
      {/* The help button covers the other corner */}
      <AttributionControl position="bottomleft" />
      <TileLayer
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution='&copy; <a href="https://openrouteservice.org" target="_blank" rel="noopener">openrouteservice.org</a> by HeiGIT, &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
        // See map.tsx: OpenStreetMap refuses requests without a Referer
        referrerPolicy="strict-origin-when-cross-origin"
      />
      <Clicks
        route={route}
        disabled={disabled}
        onClick={onClick}
        onRouteClick={onRouteClick}
      />
      <View route={route} focus={focus} />
      {route && <RouteLine route={route} stale={stale} />}
      {points.map((point, i) => (
        <PointMarker
          key={point.id}
          point={point}
          number={i}
          disabled={disabled}
          onMove={onMove}
        />
      ))}
      {route && hovered !== null && route.points[hovered] && (
        <CircleMarker
          center={latLng(route.points[hovered])}
          radius={7}
          interactive={false}
          className="fill-foreground stroke-background"
          pathOptions={{ fillOpacity: 1, weight: 3 }}
        />
      )}
    </MapContainer>
  );
}

function Clicks({
  route,
  disabled,
  onClick,
  onRouteClick,
}: Pick<Props, 'route' | 'disabled' | 'onClick' | 'onRouteClick'>) {
  const map = useMapEvents({
    click: ({ latlng, layerPoint }: LeafletMouseEvent) => {
      if (disabled) return;
      const hit =
        route &&
        nearestOnLine(
          route.points.map((point) => map.latLngToLayerPoint(latLng(point))),
          layerPoint,
          CLICK_TOLERANCE,
        );
      if (hit)
        onRouteClick(
          position(map.layerPointToLatLng([hit.x, hit.y])),
          hit.index,
        );
      else onClick(position(latlng));
    },
  });
  return null;
}

/** Shows a new route in full, or the place just chosen */
function View({ route, focus }: Pick<Props, 'route' | 'focus'>) {
  const map = useMap();
  // The columns beside the map change its size, not only the window
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  useEffect(() => {
    if (route)
      map.fitBounds(new LatLngBounds(route.points.map(latLng)), {
        padding: [40, 40],
        animate: false,
      });
  }, [map, route]);
  useEffect(() => {
    if (focus)
      map.setView(latLng(focus.at), Math.max(map.getZoom(), START_ZOOM), {
        animate: false,
      });
  }, [map, focus]);
  return null;
}

function RouteLine({
  route: { points, segments },
  stale,
}: {
  route: PlannedRouteDto;
  stale: boolean;
}) {
  const line = useMemo(() => points.map(latLng), [points]);
  const parts = segments.length
    ? segments
    : [[0, points.length - 1, 'unknown'] as const];
  return (
    <>
      <Polyline
        positions={line}
        interactive={false}
        pathOptions={{ color: 'white', weight: 9, opacity: 0.9 }}
      />
      {parts.map(([from, to, group]) => (
        <Polyline
          key={`${from}-${to}-${group}`}
          positions={line.slice(from, to + 1)}
          interactive={false}
          // Read once, when the line is drawn: not part of pathOptions
          className={SURFACE_STYLES[group].line}
          pathOptions={{
            weight: 5,
            opacity: stale ? 0.5 : 1,
          }}
        />
      ))}
    </>
  );
}

const PIN =
  'grid size-7 cursor-grab place-items-center rounded-full border-2 border-background text-xs font-bold shadow-md';

function PointMarker({
  point: { id, at },
  number,
  disabled,
  onMove,
}: {
  point: PlannerPoint;
  /** Among all points; the start is 0 */
  number: number;
  disabled: boolean;
  onMove: Props['onMove'];
}) {
  const isEdge = id === START_ID || id === END_ID;
  const name =
    id === START_ID
      ? m.route_plan_start()
      : id === END_ID
        ? m.route_plan_end()
        : m.route_plan_waypoint({ number });
  const text = id === START_ID ? 'A' : id === END_ID ? 'B' : String(number);
  const icon = useMemo(
    () =>
      divIcon({
        className: '',
        iconSize: [28, 28],
        html: `<span class="${PIN} ${
          isEdge
            ? 'bg-primary text-primary-foreground'
            : 'bg-foreground text-background'
        }">${text}</span>`,
      }),
    [isEdge, text],
  );
  if (!at) return null;
  return (
    <Marker
      position={latLng(at)}
      icon={icon}
      title={name}
      alt={name}
      draggable={!disabled}
      eventHandlers={{
        dragend: ({ target }) => onMove(id, position(target.getLatLng())),
      }}
    />
  );
}
