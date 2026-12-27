import { useRoutingServiceQuery } from '@/api/routing-service';
import {
  TrainingRouteAPI,
  useGetTrainingRouteQuery,
  useRemoveTrainingRouteMutation,
  useRouteSurfacesQuery,
  useSetTrainingRouteMutation,
} from '@/api/training-route';
import { useFeature } from '@/hooks/use-feature';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { isCapacitor } from '@/utils/capacitor';
import { downloadFile } from '@/utils/csv';
import { getDateLocale } from '@/utils/locales';
import { shareFile } from '@/utils/share-file';
import { Download, MapPinned, Share2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Feature, ROUTE_PLAN_CREDIT } from '@openathlete/shared';

import { type PickedRoute, routeSource } from '../coach-routes/picked-route';
import { useRouteFacts } from '../coach-routes/use-route-facts';
import { Map } from '../map/map';
import {
  EditRouteButton,
  PlanRouteButton,
} from '../route-planner/plan-route-button';
import { RouteDetails } from '../route-planner/route-details';
import type { PlannedSession } from '../route-planner/session-preset';
import { EarlyAccessChip, FeatureGate } from '../supporter-perks/locks';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Skeleton } from '../ui/skeleton';
import { activityFileName } from './activity-file-name';
import { TrainingRouteDialog } from './training-route-dialog';

type Props = {
  eventId: number;
  /** Whose session it is */
  athleteId: number;
  /** What a new route is planned from */
  session: PlannedSession;
};

/** Where to run a session: an earlier run, a kept route, or one planned now */
export function TrainingRouteCard({ eventId, athleteId, session }: Props) {
  const facts = useRouteFacts();
  const native = isCapacitor();
  const { available, hidden } = useFeature(Feature.TRAINING_ROUTES);
  const [choosing, setChoosing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [hovered, setHovered] = useState<number | null>(null);
  const {
    data: route,
    isPending,
    isError,
    refetch,
  } = useGetTrainingRouteQuery(eventId);
  const saving = useSetTrainingRouteMutation();
  const removal = useRemoveTrainingRouteMutation();
  const polyline = useMemo(
    () => route?.points.map(([lat, lon]) => [lat, lon]),
    [route],
  );
  // Of the route before, for a moment after another one is taken
  const shown =
    route && hovered !== null && hovered < route.points.length ? hovered : null;

  // What it runs on is looked up with the user's key; without one, or an
  // answer, it stays open
  const unknown = available && !!route && route.surfaces === null;
  const service = useRoutingServiceQuery(unknown);
  const lookup = useRouteSurfacesQuery(
    eventId,
    unknown && service.data?.state === 'connected',
  );
  const surfaces =
    route?.surfaces ??
    lookup.data ??
    (service.isLoading || lookup.isLoading ? undefined : []);

  const use = (picked: PickedRoute) =>
    saving.mutate(
      { eventId, body: routeSource(picked) },
      {
        onSuccess: () => {
          toast.success(m.training_route_saved());
          setChoosing(false);
        },
        onError: () => toast.error(m.training_route_failed()),
      },
    );
  const plan = (
    <PlanRouteButton session={session} athleteId={athleteId} onPlanned={use} />
  );

  // The web view of the apps has no download folder: the share sheet takes the
  // file there, to Garmin Connect for example
  const exportGpx = async () => {
    if (!route) return;
    setExporting(true);
    try {
      const name = activityFileName(
        { name: route.name, startDate: route.recordedAt ?? new Date() },
        'gpx',
      );
      const blob = await TrainingRouteAPI.getRouteGpx(eventId);
      if (native) {
        await shareFile(new File([blob], name, { type: blob.type }), {
          title: name,
        });
      } else {
        downloadFile(name, blob);
      }
    } catch {
      toast.error(
        native ? m.file_export_failed() : m.activity_gpx_download_failed(),
      );
    } finally {
      setExporting(false);
    }
  };

  // Nothing to show, and nothing this build may offer
  if (hidden && !route) return null;

  return (
    <Card data-training-route>
      <CardHeader className="flex flex-row flex-wrap items-center gap-2">
        <CardTitle>{m.training_route()}</CardTitle>
        <EarlyAccessChip feature={Feature.TRAINING_ROUTES} />
      </CardHeader>
      <CardContent className="space-y-3">
        {isPending ? (
          <Skeleton className="h-12 w-full" />
        ) : isError ? (
          <>
            <p className="text-sm text-muted-foreground">
              {m.training_route_load_failed()}
            </p>
            <Button variant="outline" onClick={() => refetch()}>
              {m.offline_retry()}
            </Button>
          </>
        ) : route && polyline ? (
          <>
            <Map
              className="h-56 w-full rounded-md md:h-72"
              polyline={polyline}
              pins={shown === null ? undefined : [polyline[shown]]}
            />
            {available ? (
              <RouteDetails
                {...route}
                ascent={route.elevationGain}
                surfaces={surfaces}
                hovered={shown}
                onHover={setHovered}
                wide
              />
            ) : (
              <p className="font-medium tabular-nums">
                {facts({ ...route, source: null })}
              </p>
            )}
            <p className="text-sm break-words text-muted-foreground">
              {[
                route.recordedAt
                  ? m.training_route_from({
                      name: route.name,
                      date: new Date(route.recordedAt).toLocaleDateString(
                        getDateLocale(getLocale()),
                        { day: 'numeric', month: 'short', year: 'numeric' },
                      ),
                    })
                  : route.name,
                route.source,
                available &&
                  surfaces?.length &&
                  !route.source?.includes(ROUTE_PLAN_CREDIT) &&
                  ROUTE_PLAN_CREDIT,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                isLoading={exporting}
                onClick={exportGpx}
                data-route-gpx
              >
                {native ? <Share2 /> : <Download />}
                {native
                  ? m.share_file_format({ format: 'GPX' })
                  : m.activity_gpx_download()}
              </Button>
              {available && (
                <Button variant="outline" onClick={() => setChoosing(true)}>
                  {m.training_route_change()}
                </Button>
              )}
              {available && route.editable && (
                <EditRouteButton
                  basedOn={{ eventId }}
                  name={route.name}
                  session={session}
                  onPlanned={use}
                />
              )}
              {available && plan}
              <Button
                variant="ghost"
                isLoading={removal.isPending}
                onClick={() =>
                  removal.mutate(eventId, {
                    onSuccess: () => toast.success(m.training_route_removed()),
                    onError: () => toast.error(m.training_route_failed()),
                  })
                }
              >
                {m.remove()}
              </Button>
            </div>
          </>
        ) : (
          <FeatureGate feature={Feature.TRAINING_ROUTES} place="session-route">
            <p className="text-sm text-muted-foreground">
              {m.training_route_hint_any()}
            </p>
            <div className="grid gap-2 md:grid-cols-2">
              <Button
                variant="outline"
                onClick={() => setChoosing(true)}
                data-choose-route
              >
                <MapPinned />
                {m.training_route_choose_any()}
              </Button>
              {plan}
            </div>
          </FeatureGate>
        )}
      </CardContent>
      <TrainingRouteDialog
        owner={{ eventId }}
        open={choosing}
        onClose={() => setChoosing(false)}
        isSaving={saving.isPending}
        manageLink
        onUse={use}
      />
    </Card>
  );
}
