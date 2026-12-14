import { useSeasonEventsQuery } from '@/api/event';
import { useIsMobile } from '@/hooks/use-mobile';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';

import {
  ActivityEvent,
  formatDuration,
  getSportConfig,
} from '@openathlete/shared';

import { GarminAttribution } from '../garmin-attribution/garmin-attribution';
import { ChoiceChip } from '../ui/choice-chip';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';
import { Loader } from '../ui/loader';
import {
  COMPARE_PERIODS,
  ComparePeriod,
  compareCandidates,
  comparePeriodStart,
} from './compare-candidates';

type Source = Pick<ActivityEvent, 'eventId' | 'sport' | 'athleteId'>;

interface P {
  /** The activity to compare: its athlete's others of its sport are offered */
  event: Source;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (eventId: number) => void;
}

const PERIOD_LABELS: Record<ComparePeriod, () => string> = {
  '3m': m.activity_compare_period_3m,
  '1y': m.activity_compare_period_1y,
  '2y': m.activity_compare_period_2y,
};

/** Picks the activity another one is compared with */
export function CompareActivityDialog({
  event,
  open,
  onOpenChange,
  onPick,
}: P) {
  const isMobile = useIsMobile();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        mobileFullscreen
        className="sm:max-w-lg"
        data-compare-picker
        // A phone's keyboard would hide the list before the athlete searches
        onOpenAutoFocus={(e) => isMobile && e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{m.activity_compare_pick_title()}</DialogTitle>
          <DialogDescription>
            {m.activity_compare_pick_description()}
          </DialogDescription>
        </DialogHeader>
        <CandidateList event={event} onPick={onPick} />
      </DialogContent>
    </Dialog>
  );
}

// Mounted with the open dialog: each opening reads the season up to now
function CandidateList({
  event,
  onPick,
}: {
  event: Source;
  onPick: (eventId: number) => void;
}) {
  const units = useUnits();
  const [now] = useState(() => new Date());
  const [search, setSearch] = useState('');
  const [period, setPeriod] = useState<ComparePeriod>('1y');
  // The longest period at once: switching periods filters, without a request
  const [loadFrom] = useState(() => comparePeriodStart('2y', now));
  const {
    data: events,
    isPending,
    isError,
  } = useSeasonEventsQuery(loadFrom, now, event.athleteId ?? undefined);

  const candidates = useMemo(
    () =>
      compareCandidates(events ?? [], event, {
        search,
        from: comparePeriodStart(period, now),
      }),
    [events, event, search, period, now],
  );
  const showDistance = getSportConfig(event.sport).showDistance;
  const dateFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(getLocale(), {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    [],
  );

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={m.activity_compare_search()}
          aria-label={m.activity_compare_search()}
          className="h-11 pl-9"
        />
      </div>
      <div
        role="group"
        aria-label={m.activity_compare_period()}
        className="flex flex-wrap gap-2"
      >
        {COMPARE_PERIODS.map((value) => (
          <ChoiceChip
            key={value}
            label={PERIOD_LABELS[value]()}
            selected={period === value}
            onToggle={() => setPeriod(value)}
          />
        ))}
      </div>
      {isError ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {m.activity_compare_load_failed()}
        </p>
      ) : isPending && event.athleteId ? (
        <div className="flex justify-center py-6">
          <Loader />
        </div>
      ) : candidates.length === 0 ? (
        <p
          className="py-6 text-center text-sm text-muted-foreground"
          data-compare-empty
        >
          {m.activity_compare_empty()}
        </p>
      ) : (
        <ul className="-mx-2 md:max-h-[50vh] md:overflow-y-auto">
          {candidates.map((candidate) => (
            <li key={candidate.eventId}>
              <button
                type="button"
                onClick={() => onPick(candidate.eventId)}
                className="flex min-h-11 w-full flex-col items-start rounded-md px-2 py-2 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                data-compare-candidate={candidate.eventId}
              >
                <span className="w-full truncate font-medium">
                  {candidate.name}
                </span>
                <span className="text-sm text-muted-foreground">
                  {[
                    dateFormat.format(new Date(candidate.startDate)),
                    showDistance && candidate.doneMeters
                      ? `${units.formatDist(candidate.doneMeters)} ${units.distanceLabel}`
                      : null,
                    candidate.doneSeconds
                      ? formatDuration(candidate.doneSeconds)
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <GarminAttribution athleteId={event.athleteId ?? undefined} kind="data" />
    </div>
  );
}
