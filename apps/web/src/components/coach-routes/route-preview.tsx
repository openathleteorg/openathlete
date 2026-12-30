import { useCoachRouteQuery } from '@/api/coach-route';
import { useGetEventStreamQuery } from '@/api/event';
import { m } from '@/paraglide/messages';
import { type ReactNode, useMemo } from 'react';

import { Map } from '../map/map';
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Skeleton } from '../ui/skeleton';
import type { PickedRoute } from './picked-route';
import { useRouteFacts } from './use-route-facts';

/** Enough points for the shape of a route on a map this small */
const PREVIEW_POINTS = 600;
const PREVIEW_KEYS = ['latlng'];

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
        <CoachRouteMap id={route.coachRouteId} />
      ) : (
        <RunMap eventId={route.eventId} />
      )}
      <DialogFooter>{children}</DialogFooter>
    </>
  );
}

function RunMap({ eventId }: { eventId: number }) {
  const { data, isPending } = useGetEventStreamQuery(
    eventId,
    PREVIEW_POINTS,
    PREVIEW_KEYS,
  );
  return <TrackMap polyline={data?.latlng} isPending={isPending} />;
}

function CoachRouteMap({ id }: { id: number }) {
  const { data, isPending } = useCoachRouteQuery(id);
  const polyline = useMemo(
    () => data?.points.map(([lat, lon]) => [lat, lon]),
    [data],
  );
  return <TrackMap polyline={polyline} isPending={isPending} />;
}

function TrackMap({
  polyline,
  isPending,
}: {
  polyline?: number[][];
  isPending: boolean;
}) {
  if (isPending) return <Skeleton className="h-80 w-full" />;
  return polyline ? (
    <Map className="h-80 w-full rounded-md" polyline={polyline} />
  ) : (
    <p className="py-6 text-center text-sm text-muted-foreground">
      {m.training_route_load_failed()}
    </p>
  );
}
