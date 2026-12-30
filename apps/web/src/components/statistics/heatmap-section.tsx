import { useStatisticsHeatmapQuery } from '@/api/statistics';
import { EarlyAccessChip } from '@/components/supporter-perks/locks';
import { useFeature } from '@/hooks/use-feature';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { activityPath } from '@/routes/paths';
import { sportTypeLabelMap } from '@/utils/label-map/core';
import { getDateLocale } from '@/utils/locales';
import 'leaflet/dist/leaflet.css';
import { useMemo, useState } from 'react';
import { MapContainer, Popup, useMapEvents } from 'react-leaflet';
import { Link } from 'react-router-dom';

import {
  Feature,
  SPORT_TYPE,
  SportGroup,
  StatisticsHeatmapDto,
} from '@openathlete/shared';

import { Card, CardContent } from '../ui/card';
import { Skeleton } from '../ui/skeleton';
import {
  HeatTrack,
  HeatmapLayer,
  busiestBounds,
  prepareTracks,
  tracksNear,
  worldToLatLng,
} from './heatmap-layer';
import {
  BaseMap,
  PALETTE_COLOURS,
  Palette,
  useMapAppearance,
} from './map-appearance';
import { useLayer, useZoom } from './map-hooks';
import {
  BaseMapLayer,
  ClusterCircles,
  MapPreparing,
  MapStyleControls,
  WeightedPoint,
} from './map-pieces';
import { StatSection } from './stat-section';
import { Period } from './statistics-period';

interface P {
  athleteId: number;
  period: Period | null;
  sport: SPORT_TYPE | null;
  group: SportGroup | null;
}

/** Up to this zoom, circles with counts stand for the lines */
export const HEATMAP_CIRCLES_UNTIL = 8;
/** Activities listed on a click; the rest are counted */
const LISTED = 8;

type Activity = StatisticsHeatmapDto['activities'][number];

function Heat({
  tracks,
  palette,
  base,
}: {
  tracks: HeatTrack[];
  palette: Palette;
  base: BaseMap;
}) {
  const zoom = useZoom();
  const lines = zoom > HEATMAP_CIRCLES_UNTIL;
  useLayer(
    () => (lines ? new HeatmapLayer(tracks, palette, base) : null),
    [tracks, palette, base, lines],
  );
  return null;
}

function Starts({
  tracks,
  palette,
}: {
  tracks: HeatTrack[];
  palette: Palette;
}) {
  const zoom = useZoom();
  // Where each recording started
  const points = useMemo<WeightedPoint[]>(
    () =>
      tracks.map(({ lines: [first] }) => {
        const { lat, lng } = worldToLatLng(first[0], first[1]);
        return { lat, lng, weight: 1 };
      }),
    [tracks],
  );
  if (zoom > HEATMAP_CIRCLES_UNTIL) return null;
  return (
    <ClusterCircles
      points={points}
      colour={PALETTE_COLOURS[palette].swatch}
      zoomTo={HEATMAP_CIRCLES_UNTIL + 2}
    />
  );
}

/** A click on the lines lists the recordings that went there */
function ClickList({
  activities,
  tracks,
}: {
  activities: Activity[];
  tracks: HeatTrack[];
}) {
  const [found, setFound] = useState<{
    lat: number;
    lng: number;
    items: Activity[];
  } | null>(null);
  const map = useMapEvents({
    click: (event) => {
      if (map.getZoom() <= HEATMAP_CIRCLES_UNTIL) return;
      const { lat, lng } = event.latlng;
      const items = tracksNear(tracks, lat, lng, map.getZoom())
        .map((index) => activities[index])
        // Newest first
        .sort((a, b) => b.startDate.localeCompare(a.startDate));
      setFound(items.length ? { lat, lng, items } : null);
    },
  });
  const date = useMemo(
    () =>
      new Intl.DateTimeFormat(getDateLocale(getLocale()), {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    [],
  );
  if (!found) return null;
  const rest = found.items.length - LISTED;
  return (
    <Popup
      position={[found.lat, found.lng]}
      eventHandlers={{ remove: () => setFound(null) }}
    >
      <div className="min-w-48 space-y-1.5" data-heatmap-popup>
        <p className="text-xs font-medium">
          {m.heatmap_here({ count: found.items.length })}
        </p>
        <ul className="space-y-1">
          {found.items.slice(0, LISTED).map((activity) => (
            <li key={activity.eventId} className="text-xs leading-snug">
              <Link to={activityPath(activity.eventId)} className="underline">
                {activity.name}
              </Link>
              <span className="block text-muted-foreground">
                {date.format(new Date(activity.startDate))} ·{' '}
                {sportTypeLabelMap[activity.sport as SPORT_TYPE] ??
                  activity.sport}
              </span>
            </li>
          ))}
        </ul>
        {rest > 0 && (
          <p className="text-xs text-muted-foreground">
            {m.heatmap_more({ count: rest })}
          </p>
        )}
      </div>
    </Popup>
  );
}

function Heatmap({ data }: { data: StatisticsHeatmapDto }) {
  const { palette, base } = useMapAppearance();
  const number = useMemo(() => new Intl.NumberFormat(getLocale()), []);
  const tracks = useMemo(
    () => prepareTracks(data.activities.map(({ track }) => track)),
    [data],
  );
  const view = useMemo(() => busiestBounds(tracks), [tracks]);

  if (data.preparing) return <MapPreparing pending={data.pending} />;
  if (!view) {
    return (
      <p className="text-sm text-muted-foreground">
        {data.pending > 0
          ? m.heatmap_pending({ count: number.format(data.pending) })
          : m.heatmap_empty()}
      </p>
    );
  }
  return (
    <div className="space-y-3" data-heatmap>
      <p className="text-sm text-muted-foreground">
        {m.heatmap_description({ count: number.format(tracks.length) })}
      </p>
      <Card className="gap-0 overflow-hidden py-0">
        <MapStyleControls />
        <MapContainer
          bounds={view}
          // Leaflet stacks its panes up to z-index 1000: without a stacking
          // context of its own the map covers the sticky headers
          className={`stat-map isolate h-[28rem] w-full map-surface-${base}`}
          // The page scrolls past the map: the wheel must not zoom it
          scrollWheelZoom={false}
          zoomAnimation={false}
        >
          <BaseMapLayer base={base} />
          <Heat tracks={tracks} palette={palette} base={base} />
          <Starts tracks={tracks} palette={palette} />
          <ClickList activities={data.activities} tracks={tracks} />
        </MapContainer>
        <CardContent className="p-3 text-xs text-muted-foreground">
          {m.heatmap_hint()}
          {data.total > tracks.length && (
            <span className="mt-1 block" data-heatmap-capped>
              {m.heatmap_capped({
                shown: number.format(tracks.length),
                total: number.format(data.total),
              })}
            </span>
          )}
        </CardContent>
      </Card>
      {data.pending > 0 && (
        <p className="text-xs text-muted-foreground">
          {m.heatmap_pending({ count: number.format(data.pending) })}
        </p>
      )}
    </div>
  );
}

/**
 * Every recording of the period on one map, brighter where they pile up.
 * For the athlete alone: the lines show where they live.
 */
export function HeatmapSection({ athleteId, period, sport, group }: P) {
  const { available } = useFeature(Feature.ACTIVITY_MAPS);
  if (!available) return null;
  return (
    <StatSection
      title={m.heatmap_title()}
      id="heatmap"
      actions={<EarlyAccessChip feature={Feature.ACTIVITY_MAPS} />}
    >
      {(visible) => (
        <Loaded
          athleteId={athleteId}
          period={period}
          sport={sport}
          group={group}
          visible={visible}
        />
      )}
    </StatSection>
  );
}

function Loaded({
  athleteId,
  period,
  sport,
  group,
  visible,
}: P & { visible: boolean }) {
  const { data } = useStatisticsHeatmapQuery(
    {
      athleteId,
      from: period?.start ?? new Date(0),
      to: period?.end ?? new Date(),
      sport: sport ?? undefined,
      group: group ?? undefined,
    },
    visible && !!period,
  );
  if (!data) return <Skeleton className="h-[28rem] w-full" />;
  return <Heatmap data={data} />;
}
