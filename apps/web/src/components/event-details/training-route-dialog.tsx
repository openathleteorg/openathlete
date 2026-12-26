import { useGetEventStreamQuery } from '@/api/event';
import {
  type RouteFilters,
  useRouteCandidatesQuery,
  useSetTrainingRouteMutation,
} from '@/api/training-route';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getDateLocale } from '@/utils/locales';
import { subMonths } from 'date-fns';
import { ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import {
  METERS_PER_FOOT,
  type RouteCandidateDto,
  SPORT_TYPE,
} from '@openathlete/shared';

import { Map } from '../map/map';
import { Button } from '../ui/button';
import { ChoiceChip } from '../ui/choice-chip';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import { Skeleton } from '../ui/skeleton';

const DEBOUNCE_MS = 200;
/** Enough points for the shape of a run on a map this small */
const PREVIEW_POINTS = 600;
const PREVIEW_KEYS = ['latlng'];
const ALL_TIME = 'all';
const PERIODS = [3, 12, 24];

type Fields = Record<
  'name' | 'minDistance' | 'maxDistance' | 'minElevation' | 'maxElevation',
  string
>;
const NO_FIELDS: Fields = {
  name: '',
  minDistance: '',
  maxDistance: '',
  minElevation: '',
  maxElevation: '',
};

/** Metres from what was typed, "8,5" included; no limit until it is a number */
function toMetres(typed: string, metresPerUnit: number): number | undefined {
  const value = Number(typed.trim().replace(',', '.'));
  return typed.trim() && value >= 0
    ? Math.min(value * metresPerUnit, 1_000_000)
    : undefined;
}

type Props = { eventId: number; open: boolean; onClose: () => void };

/** The athlete's earlier runs with GPS: filter, look at one, take its route */
export function TrainingRouteDialog({ eventId, open, onClose }: Props) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent mobileFullscreen className="sm:max-w-xl">
        {/* Mounted with the dialog: it opens on a fresh list */}
        <RoutePicker eventId={eventId} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}

function RoutePicker({ eventId, onClose }: Omit<Props, 'open'>) {
  const units = useUnits();
  const [fields, setFields] = useState(NO_FIELDS);
  const [typed, setTyped] = useState(NO_FIELDS);
  const [sport, setSport] = useState<RouteFilters['sport']>();
  const [period, setPeriod] = useState(ALL_TIME);
  const [since, setSince] = useState<Date>();
  const [selected, setSelected] = useState<RouteCandidateDto | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setTyped(fields), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [fields]);

  const metresPerDistance = 1 / units.distanceValue(1);
  const metresPerElevation =
    units.unitSystem === 'IMPERIAL' ? METERS_PER_FOOT : 1;
  const candidates = useRouteCandidatesQuery(eventId, {
    name: typed.name.trim() || undefined,
    sport,
    since,
    minDistance: toMetres(typed.minDistance, metresPerDistance),
    maxDistance: toMetres(typed.maxDistance, metresPerDistance),
    minElevationGain: toMetres(typed.minElevation, metresPerElevation),
    maxElevationGain: toMetres(typed.maxElevation, metresPerElevation),
  });
  const runs = candidates.data?.pages.flatMap((page) => page.runs) ?? [];

  const facts = (run: RouteCandidateDto) =>
    [
      new Date(run.startDate).toLocaleDateString(getDateLocale(getLocale()), {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
      `${units.formatDist(run.distance)} ${units.distanceUnit}`,
      `${units.elevation(run.elevationGain)} ${units.elevationLabel} ↑`,
      run.source,
    ]
      .filter(Boolean)
      .join(' · ');

  if (selected) {
    return (
      <RoutePreview
        eventId={eventId}
        run={selected}
        facts={facts(selected)}
        onBack={() => setSelected(null)}
        onClose={onClose}
      />
    );
  }

  const range = (
    label: string,
    min: 'minDistance' | 'minElevation',
    max: 'maxDistance' | 'maxElevation',
  ) => (
    <fieldset className="min-w-0 space-y-1">
      <legend className="text-sm font-medium">{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        {[
          { key: min, text: m.min() },
          { key: max, text: m.max() },
        ].map(({ key, text }) => (
          <Input
            key={key}
            inputMode="decimal"
            placeholder={text}
            aria-label={`${label}, ${text}`}
            value={fields[key]}
            onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
          />
        ))}
      </div>
    </fieldset>
  );

  return (
    <>
      <DialogHeader>
        <DialogTitle>{m.training_route_choose()}</DialogTitle>
        <DialogDescription>{m.training_route_hint()}</DialogDescription>
      </DialogHeader>
      <div className="min-w-0 space-y-3">
        <Input
          type="search"
          maxLength={100}
          placeholder={m.training_route_search()}
          aria-label={m.training_route_search()}
          value={fields.name}
          onChange={(e) => setFields({ ...fields, name: e.target.value })}
        />
        <div className="flex flex-wrap gap-2">
          {[
            { value: SPORT_TYPE.RUNNING, label: m.sport_running() } as const,
            {
              value: SPORT_TYPE.TRAIL_RUNNING,
              label: m.sport_trail_running(),
            } as const,
          ].map(({ value, label }) => (
            <ChoiceChip
              key={value}
              label={label}
              selected={sport === value}
              onToggle={() => setSport(sport === value ? undefined : value)}
            />
          ))}
          <Select
            value={period}
            onValueChange={(next) => {
              setPeriod(next);
              setSince(
                next === ALL_TIME
                  ? undefined
                  : subMonths(new Date(), Number(next)),
              );
            }}
          >
            <SelectTrigger
              className="min-h-11"
              aria-label={m.training_route_period()}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_TIME}>{m.all_time()}</SelectItem>
              {PERIODS.map((months) => (
                <SelectItem key={months} value={String(months)}>
                  {m.calendar_season_months({ months })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {range(
            `${m.distance()} (${units.distanceUnit})`,
            'minDistance',
            'maxDistance',
          )}
          {range(
            `${m.elevation_gain()} (${units.elevationLabel})`,
            'minElevation',
            'maxElevation',
          )}
        </div>
      </div>
      <div
        className="min-w-0 md:h-72 md:overflow-y-auto"
        aria-busy={candidates.isFetching}
      >
        {candidates.isPending ? (
          <div className="space-y-2">
            {[0, 1, 2, 3].map((row) => (
              <Skeleton key={row} className="h-14 w-full" />
            ))}
          </div>
        ) : candidates.isError && !runs.length ? (
          <div className="space-y-3 py-6 text-center">
            <p className="text-sm text-muted-foreground">
              {m.training_route_runs_failed()}
            </p>
            <Button variant="outline" onClick={() => candidates.refetch()}>
              {m.offline_retry()}
            </Button>
          </div>
        ) : runs.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {m.training_route_empty()}
          </p>
        ) : (
          <>
            <ul className="divide-y">
              {runs.map((run) => (
                <li key={run.eventId}>
                  <button
                    type="button"
                    className="flex min-h-14 w-full items-center gap-3 rounded-md px-2 py-2 text-left outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring/50"
                    onClick={() => setSelected(run)}
                    data-route-candidate={run.eventId}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {run.name}
                      </span>
                      <span className="block text-sm text-muted-foreground tabular-nums">
                        {facts(run)}
                      </span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  </button>
                </li>
              ))}
            </ul>
            {candidates.hasNextPage && (
              <Button
                variant="ghost"
                className="mt-2 w-full"
                isLoading={candidates.isFetchingNextPage}
                onClick={() => candidates.fetchNextPage()}
              >
                {m.training_route_more()}
              </Button>
            )}
          </>
        )}
      </div>
    </>
  );
}

function RoutePreview({
  eventId,
  run,
  facts,
  onBack,
  onClose,
}: {
  eventId: number;
  run: RouteCandidateDto;
  facts: string;
  onBack: () => void;
  onClose: () => void;
}) {
  const { data: stream, isPending } = useGetEventStreamQuery(
    run.eventId,
    PREVIEW_POINTS,
    PREVIEW_KEYS,
  );
  const mutation = useSetTrainingRouteMutation();

  return (
    <>
      <DialogHeader>
        <DialogTitle className="break-words">{run.name}</DialogTitle>
        <DialogDescription className="tabular-nums">{facts}</DialogDescription>
      </DialogHeader>
      {isPending ? (
        <Skeleton className="h-80 w-full" />
      ) : stream?.latlng ? (
        <Map className="h-80 w-full rounded-md" polyline={stream.latlng} />
      ) : (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {m.training_route_load_failed()}
        </p>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={onBack}>
          {m.onboarding_back()}
        </Button>
        <Button
          isLoading={mutation.isPending}
          onClick={() =>
            mutation.mutate(
              { eventId, activityEventId: run.eventId },
              {
                onSuccess: () => {
                  toast.success(m.training_route_saved());
                  onClose();
                },
                onError: () => toast.error(m.training_route_failed()),
              },
            )
          }
          data-use-route
        >
          {m.training_route_use()}
        </Button>
      </DialogFooter>
    </>
  );
}
