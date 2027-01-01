import { useGetTrainingRouteQuery } from '@/api/training-route';
import type { PickedRoute } from '@/components/coach-routes/picked-route';
import { useRouteFacts } from '@/components/coach-routes/use-route-facts';
import { TrainingRouteDialog } from '@/components/event-details/training-route-dialog';
import { useFeature } from '@/hooks/use-feature';
import { m } from '@/paraglide/messages';
import { MapPinned } from 'lucide-react';
import { useState } from 'react';

import { Feature, type SPORT_TYPE } from '@openathlete/shared';

import { FeatureGate } from '../../supporter-perks/locks';
import { Button } from '../../ui/button';
import { Skeleton } from '../../ui/skeleton';

/** Undefined leaves the session's route as it is, null removes it */
export type RouteChoice = PickedRoute | null | undefined;

type Props = {
  /** The session, once it exists */
  eventId?: number;
  /** Whose earlier activities; the user's own by default */
  athleteId?: number;
  sport: SPORT_TYPE;
  choice: RouteChoice;
  onChange: (choice: RouteChoice) => void;
};

/** Where to go, chosen with the rest and saved with the session */
export function RouteField({
  eventId,
  athleteId,
  sport,
  choice,
  onChange,
}: Props) {
  const facts = useRouteFacts();
  const { available, hidden } = useFeature(Feature.TRAINING_ROUTES);
  const [choosing, setChoosing] = useState(false);
  const planned = useGetTrainingRouteQuery(eventId);
  const route = choice === undefined ? planned.data : choice;

  // Nothing to show, and nothing this build may offer
  if (hidden && !route) return null;

  return (
    <div className="space-y-2" data-route-field>
      <p className="text-sm font-medium">{m.training_route()}</p>
      {choice === undefined && planned.isLoading ? (
        <Skeleton className="h-9 w-full" />
      ) : choice === undefined && planned.isError ? (
        <p className="text-sm text-muted-foreground">
          {m.training_route_load_failed()}
        </p>
      ) : route ? (
        <div className="space-y-2 rounded-lg border p-3">
          <div className="min-w-0 text-sm">
            <p className="font-medium break-words">{route.name}</p>
            <p className="text-muted-foreground tabular-nums">
              {facts({
                distance: route.distance,
                elevationGain: route.elevationGain,
                source: route.source,
              })}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {available && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="max-md:h-11"
                onClick={() => setChoosing(true)}
              >
                {m.training_route_change()}
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="max-md:h-11"
              onClick={() => onChange(null)}
            >
              {m.remove()}
            </Button>
          </div>
        </div>
      ) : (
        <FeatureGate feature={Feature.TRAINING_ROUTES} place="session-form">
          <Button
            type="button"
            variant="outline"
            className="w-full max-md:h-11"
            onClick={() => setChoosing(true)}
            data-choose-route
          >
            <MapPinned />
            {m.training_route_choose_any()}
          </Button>
        </FeatureGate>
      )}
      <TrainingRouteDialog
        owner={{ athleteId }}
        sport={sport}
        open={choosing}
        onClose={() => setChoosing(false)}
        onUse={(picked) => {
          onChange(picked);
          setChoosing(false);
        }}
      />
    </div>
  );
}
