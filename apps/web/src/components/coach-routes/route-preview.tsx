import { useCoachRouteQuery } from '@/api/coach-route';
import { useGetEventStreamQuery } from '@/api/event';
import { m } from '@/paraglide/messages';
import type { ReactNode } from 'react';

import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Skeleton } from '../ui/skeleton';
import type { PickedRoute } from './picked-route';
import { RouteTrack, StoredRouteTrack } from './route-track';
import { useRouteFacts } from './use-route-facts';

/** Enough points for the shape of a route on a map this small */
const PREVIEW_POINTS = 600;
const PREVIEW_KEYS = ['latlng', 'altitude'];
const MAP_CLASS = 'h-80 w-full rounded-md';

type RouteFacts = { length: number; elevationGain: number | null };

type Props = {
  route: PickedRoute;
  /** The buttons under the map */
  children: ReactNode;
};

/** One route on the map, inside a dialog */
export function RoutePreview({ route, children }: Props) {
  const facts = useRouteFacts();
  return (
    <>
      <DialogHeader>
        <DialogTitle className="break-words">{route.name}</DialogTitle>
        <DialogDescription className="tabular-nums">
          {facts(route)}
        </DialogDescription>
      </DialogHeader>
      {'coachRouteId' in route ? (
        <CoachRouteMap
          id={route.coachRouteId}
          length={route.distance}
          elevationGain={route.elevationGain}
        />
      ) : (
        <RunMap
          eventId={route.eventId}
          length={route.distance}
          elevationGain={route.elevationGain}
        />
      )}
      <DialogFooter>{children}</DialogFooter>
    </>
  );
}

function RunMap({ eventId, ...facts }: { eventId: number } & RouteFacts) {
  const { data, isPending } = useGetEventStreamQuery(
    eventId,
    PREVIEW_POINTS,
    PREVIEW_KEYS,
  );
  if (isPending) return <MapSkeleton />;
  return data?.latlng ? (
    <RouteTrack
      track={data.latlng}
      altitudes={data.altitude}
      {...facts}
      mapClassName={MAP_CLASS}
    />
  ) : (
    <LoadFailed />
  );
}

function CoachRouteMap({ id, ...facts }: { id: number } & RouteFacts) {
  const { data, isPending } = useCoachRouteQuery(id);
  if (isPending) return <MapSkeleton />;
  return data ? (
    <StoredRouteTrack
      points={data.points}
      {...facts}
      mapClassName={MAP_CLASS}
    />
  ) : (
    <LoadFailed />
  );
}

/** As high as the map and the profile, so the buttons stay in place */
const MapSkeleton = () => <Skeleton className="h-[29.5rem] w-full" />;

const LoadFailed = () => (
  <p className="py-6 text-center text-sm text-muted-foreground">
    {m.training_route_load_failed()}
  </p>
);
