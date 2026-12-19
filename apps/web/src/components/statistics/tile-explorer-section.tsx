import { useStatisticsTilesQuery } from '@/api/statistics';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import 'leaflet/dist/leaflet.css';
import { useEffect, useMemo } from 'react';
import { MapContainer, Rectangle, TileLayer, useMap } from 'react-leaflet';

import {
  SPORT_TYPE,
  SportGroup,
  StatisticsTilesDto,
  tileBounds,
} from '@openathlete/shared';

import { Card, CardContent } from '../ui/card';
import { Skeleton } from '../ui/skeleton';
import { StatSection } from './stat-section';
import { Period } from './statistics-period';
import { TileExplorerLayer } from './tile-explorer-layer';

interface P {
  athleteId: number;
  period: Period | null;
  sport: SPORT_TYPE | null;
  group: SportGroup | null;
}

const VISITED = 'rgba(37, 99, 235, 0.3)';
const CLUSTER = 'rgba(37, 99, 235, 0.55)';
const NEW = 'rgba(249, 115, 22, 0.6)';
const OUTLINE = 'rgba(30, 64, 175, 0.35)';
const SQUARE = '#1e3a8a';

function TilesLayer({ data }: { data: StatisticsTilesDto }) {
  const map = useMap();
  useEffect(() => {
    const layer = new TileExplorerLayer(
      [
        { tiles: new Set(data.tiles), fill: VISITED },
        { tiles: new Set(data.cluster), fill: CLUSTER },
        { tiles: new Set(data.newTiles), fill: NEW },
      ],
      OUTLINE,
    );
    layer.addTo(map);
    return () => {
      layer.remove();
    };
  }, [map, data]);
  return null;
}

function Figure({
  label,
  value,
  help,
}: {
  label: string;
  value: string;
  help?: string;
}) {
  return (
    <Card className="gap-0 py-0">
      <CardContent className="space-y-1 p-4">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="text-2xl font-semibold tabular-nums">{value}</p>
        {help && <p className="text-xs text-muted-foreground">{help}</p>}
      </CardContent>
    </Card>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span
        className="size-3 rounded-[2px] border border-foreground/20"
        style={{ background: color }}
      />
      {label}
    </span>
  );
}

function TileExplorer({ data }: { data: StatisticsTilesDto }) {
  const number = useMemo(() => new Intl.NumberFormat(getLocale()), []);
  const { square } = data;
  // Around the largest square: all the tiles can span continents
  const view = useMemo(
    () =>
      square &&
      tileBounds(
        square.x - square.size,
        square.y - square.size,
        square.size * 3,
      ),
    [square],
  );
  const most = Math.max(1, ...data.years.map(({ tiles }) => tiles));

  if (!square || !view) {
    return (
      <p className="text-sm text-muted-foreground">
        {data.pending > 0
          ? m.tile_explorer_pending({ count: number.format(data.pending) })
          : m.tile_explorer_empty()}
      </p>
    );
  }
  return (
    <div className="space-y-4" data-tile-explorer>
      <p className="text-sm text-muted-foreground">
        {m.tile_explorer_description()}
      </p>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Figure
          label={m.tile_explorer_tiles()}
          value={number.format(data.tiles.length)}
        />
        <Figure
          label={m.tile_explorer_square()}
          value={`${square.size} × ${square.size}`}
          help={m.tile_explorer_square_help()}
        />
        <Figure
          label={m.tile_explorer_cluster()}
          value={number.format(data.cluster.length)}
          help={m.tile_explorer_cluster_help()}
        />
        <Figure
          label={m.tile_explorer_new()}
          value={number.format(data.newTiles.length)}
        />
      </div>
      <Card className="gap-0 overflow-hidden py-0">
        <MapContainer
          bounds={view}
          // Leaflet stacks its panes up to z-index 1000: without a stacking
          // context of its own the map covers the sticky headers
          className="isolate h-[28rem] w-full"
          // The page scrolls past the map: the wheel must not zoom it
          scrollWheelZoom={false}
          zoomAnimation={false}
        >
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          />
          <TilesLayer data={data} />
          <Rectangle
            bounds={tileBounds(square.x, square.y, square.size)}
            pathOptions={{ color: SQUARE, weight: 3, fill: false }}
            interactive={false}
          />
        </MapContainer>
        <CardContent className="flex flex-wrap gap-x-4 gap-y-1 p-3 text-xs text-muted-foreground">
          <Legend color={VISITED} label={m.tile_explorer_legend_visited()} />
          <Legend color={CLUSTER} label={m.tile_explorer_cluster()} />
          <Legend color={NEW} label={m.tile_explorer_new()} />
          <span className="flex items-center gap-1.5">
            <span
              className="size-3 rounded-[2px] border-2"
              style={{ borderColor: SQUARE }}
            />
            {m.tile_explorer_square()}
          </span>
        </CardContent>
      </Card>
      {data.years.length > 0 && (
        <Card className="gap-0 py-0">
          <CardContent className="space-y-2 p-4">
            <p className="text-sm text-muted-foreground">
              {m.tile_explorer_years()}
            </p>
            {data.years.map(({ year, tiles }) => (
              <div key={year} className="flex items-center gap-3 text-sm">
                <span className="w-10 tabular-nums text-muted-foreground">
                  {year}
                </span>
                <div className="h-3 flex-1 rounded-sm bg-muted">
                  <div
                    className="h-3 rounded-sm bg-chart-1"
                    style={{ width: `${(tiles / most) * 100}%` }}
                  />
                </div>
                <span className="w-14 text-right tabular-nums">
                  {number.format(tiles)}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
      {data.pending > 0 && (
        <p className="text-xs text-muted-foreground">
          {m.tile_explorer_pending({ count: number.format(data.pending) })}
        </p>
      )}
    </div>
  );
}

/** Which squares of the map the athlete has been in, and the largest block */
export function TileExplorerSection({ athleteId, period, sport, group }: P) {
  return (
    <StatSection title={m.tile_explorer_title()} id="tile-explorer">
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
  const { data } = useStatisticsTilesQuery(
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
  return <TileExplorer data={data} />;
}
