import {
  useGetMyAthleteQuery,
  useGetMyCoachedAthletesQuery,
} from '@/api/athlete';
import { EventAPI } from '@/api/event';
import { eventKeys } from '@/api/event/event.keys';
import { useAuthContext } from '@/contexts/auth';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { AnalyticsEvent } from '@/utils/analytics-events';
import {
  forgetCompetitionImport,
  prefilledCompetition,
  readPendingCompetitionImport,
  withReceivedFields,
} from '@/utils/competition-import';
import { useQuery } from '@tanstack/react-query';
import { usePostHog } from 'posthog-js/react';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

import {
  type AddCompetitionRequest,
  EVENT_TYPE,
  competitionRequestOrigin,
} from '@openathlete/shared';

import { CreateEventDialog } from '../create-event-dialog/create-event.dialog';
import { Label } from '../ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';

/**
 * Opens a race another site offered to add, once the user is signed in and
 * past onboarding. Mounted in the dashboard layout.
 */
export function PendingCompetitionImport() {
  const { authenticated } = useAuthContext();
  const { pathname } = useLocation();
  const onboarding = pathname === getPath(['dashboard', 'onboarding']);
  const [request, setRequest] = useState<AddCompetitionRequest | null>(null);

  useEffect(() => {
    if (authenticated && !onboarding && !request) {
      setRequest(readPendingCompetitionImport());
    }
  }, [authenticated, onboarding, pathname, request]);

  if (!request) return null;
  return (
    <CompetitionImportDialog
      request={request}
      onDone={() => {
        forgetCompetitionImport();
        setRequest(null);
      }}
    />
  );
}

function CompetitionImportDialog({
  request,
  onDone,
}: {
  request: AddCompetitionRequest;
  onDone: () => void;
}) {
  const posthog = usePostHog();
  const { data: myAthlete, isPending: myAthletePending } =
    useGetMyAthleteQuery();
  const { data: coached = [], isPending: coachedPending } =
    useGetMyCoachedAthletesQuery();
  const [chosen, setChosen] = useState<number | null>(null);
  // A coach who is also an athlete starts in their own calendar
  const athleteId =
    chosen ?? myAthlete?.athleteId ?? coached[0]?.athleteId ?? null;

  const { source, ref } = request;
  const lookup = useQuery({
    queryKey: [
      eventKeys.getEvent,
      'competition-by-ref',
      source,
      ref,
      athleteId,
    ],
    queryFn: () =>
      EventAPI.findCompetitionByRef({
        source: source!,
        ref: ref!,
        athleteId: athleteId!,
      }),
    enabled: !!source && !!ref && !!athleteId,
    staleTime: 0,
  });
  const [applyReceived, setApplyReceived] = useState(false);

  const loaded = !myAthletePending && !coachedPending;
  useEffect(() => {
    // Nobody's calendar to add it to
    if (loaded && !athleteId) onDone();
  }, [loaded, athleteId, onDone]);

  if (!loaded || !athleteId || lookup.isLoading) return null;

  const existing =
    lookup.data?.type === EVENT_TYPE.COMPETITION ? lookup.data : null;
  const origin = competitionRequestOrigin(request);
  const athletes = [
    ...(myAthlete
      ? [
          {
            athleteId: myAthlete.athleteId,
            name: m.competition_import_my_calendar(),
          },
        ]
      : []),
    ...coached
      .filter((athlete) => athlete.athleteId !== myAthlete?.athleteId)
      .map((athlete) => ({
        athleteId: athlete.athleteId,
        name:
          `${athlete.user?.firstName ?? ''} ${athlete.user?.lastName ?? ''}`.trim() ||
          m.athlete(),
      })),
  ];

  const banner = (
    <div className="space-y-3 rounded-xl bg-muted px-4 py-3 text-sm">
      {origin && (
        <p className="text-xs text-muted-foreground" data-competition-origin>
          {m.competition_import_origin({ origin })}
        </p>
      )}
      {existing && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="grow font-medium" data-competition-already-added>
            {m.competition_import_already_added()}
          </p>
          {!applyReceived && (
            <button
              type="button"
              className="rounded-full border bg-background px-3 py-1.5 text-sm hover:bg-accent max-md:min-h-11"
              onClick={() => setApplyReceived(true)}
            >
              {m.competition_import_apply_received()}
            </button>
          )}
        </div>
      )}
      {athletes.length > 1 && (
        <div className="grid gap-2">
          <Label id="competition-import-athlete">
            {m.competition_import_athlete()}
          </Label>
          <Select
            value={String(athleteId)}
            onValueChange={(value) => {
              setChosen(Number(value));
              setApplyReceived(false);
            }}
          >
            <SelectTrigger aria-labelledby="competition-import-athlete">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {athletes.map((athlete) => (
                <SelectItem
                  key={athlete.athleteId}
                  value={String(athlete.athleteId)}
                >
                  {athlete.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
    </div>
  );

  const onSaved = () =>
    posthog?.capture(AnalyticsEvent.competition_import_saved, {
      source: source ?? null,
      updated: !!existing,
    });

  if (existing) {
    return (
      <CreateEventDialog
        // A fresh form when the received fields are applied
        key={`${existing.eventId}-${applyReceived}`}
        open
        onClose={onDone}
        event={applyReceived ? withReceivedFields(existing, request) : existing}
        banner={banner}
        onSaved={onSaved}
      />
    );
  }
  const prefilledData = prefilledCompetition(request);
  return (
    <CreateEventDialog
      open
      onClose={onDone}
      date={prefilledData.startDate}
      type={EVENT_TYPE.COMPETITION}
      prefilledData={prefilledData}
      athleteId={athleteId}
      banner={banner}
      onSaved={onSaved}
    />
  );
}
