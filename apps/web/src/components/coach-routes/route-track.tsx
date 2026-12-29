import { m } from '@/paraglide/messages';
import { useMemo, useState } from 'react';

import type { RoutePoint } from '@openathlete/shared';

import { Map } from '../map/map';
import { ElevationProfile } from './elevation-profile';
import { type ProfilePoint, routeProfile } from './route-profile';

type Props = {
  track: number[][];
  /** One for each point of the track; none when the recording has no altitude */
  altitudes?: (number | null)[];
  /** Metres */
  length: number;
  /** Metres, as the route is known by; null when it is not */
  elevationGain: number | null;
  /** Size of the map */
  mapClassName: string;
};

/** A route on the map, and how it climbs below: both from its own track */
export function RouteTrack({
  track,
  altitudes,
  length,
  elevationGain,
  mapClassName,
}: Props) {
  const [hovered, setHovered] = useState<ProfilePoint | null>(null);
  const profile = useMemo(
    () => altitudes && routeProfile(track, altitudes, length),
    [track, altitudes, length],
  );
  // Not of the route before, for a moment after another one is taken
  const shown = hovered && profile?.includes(hovered) ? hovered : null;
  return (
    <div className="space-y-3">
      <Map
        className={mapClassName}
        polyline={track}
        pins={shown ? [track[shown.index]] : undefined}
      />
      {profile ? (
        <ElevationProfile
          profile={profile}
          length={length}
          elevationGain={elevationGain}
          hovered={shown}
          onHover={setHovered}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          {m.training_route_no_altitude()}
        </p>
      )}
    </div>
  );
}

/** The same for a route as it is stored: one list of points */
export function StoredRouteTrack({
  points,
  ...props
}: { points: RoutePoint[] } & Omit<Props, 'track' | 'altitudes'>) {
  const track = useMemo(() => points.map(([lat, lon]) => [lat, lon]), [points]);
  const altitudes = useMemo(
    () => points.map(([, , altitude]) => altitude),
    [points],
  );
  return <RouteTrack track={track} altitudes={altitudes} {...props} />;
}
