import {
  type RouteFilters,
  type RunOwner,
  useRouteCandidatesQuery,
} from '@/api/training-route';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { subMonths } from 'date-fns';
import { useEffect, useState } from 'react';

import {
  METERS_PER_FOOT,
  type RouteCandidateDto,
  SPORT_TYPE,
} from '@openathlete/shared';

import { Button } from '../ui/button';
import { ChoiceChip } from '../ui/choice-chip';
import { Input } from '../ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import { Skeleton } from '../ui/skeleton';
import { RouteRow } from './route-row';

const DEBOUNCE_MS = 200;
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

type Props = {
  /** Whose runs; the user's own by default */
  owner?: RunOwner;
  onSelect: (run: RouteCandidateDto) => void;
};

/** Earlier runs with GPS, to filter and pick one from */
export function RunList({ owner = {}, onSelect }: Props) {
  const units = useUnits();
  const [fields, setFields] = useState(NO_FIELDS);
  const [typed, setTyped] = useState(NO_FIELDS);
  const [sport, setSport] = useState<RouteFilters['sport']>();
  const [period, setPeriod] = useState(ALL_TIME);
  const [since, setSince] = useState<Date>();

  useEffect(() => {
    const timer = setTimeout(() => setTyped(fields), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [fields]);

  const metresPerDistance = 1 / units.distanceValue(1);
  const metresPerElevation =
    units.unitSystem === 'IMPERIAL' ? METERS_PER_FOOT : 1;
  const candidates = useRouteCandidatesQuery(owner, {
    name: typed.name.trim() || undefined,
    sport,
    since,
    minDistance: toMetres(typed.minDistance, metresPerDistance),
    maxDistance: toMetres(typed.maxDistance, metresPerDistance),
    minElevationGain: toMetres(typed.minElevation, metresPerElevation),
    maxElevationGain: toMetres(typed.maxElevation, metresPerElevation),
  });
  const runs = candidates.data?.pages.flatMap((page) => page.runs) ?? [];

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
                  <RouteRow
                    route={run}
                    onClick={() => onSelect(run)}
                    data-route-candidate={run.eventId}
                  />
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
