import { useGetMyAthleteQuery } from '@/api/athlete';
import {
  useCreateMetricMutation,
  useGetLatestMetricsQuery,
  useHeartRateSuggestionQuery,
} from '@/api/metric';
import { invalidateMetricDependentQueries } from '@/api/metric/metric.keys';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { toast } from 'sonner';

import { METRIC_TYPE, isMetricValueAllowed } from '@openathlete/shared';

import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';

/** What most adults rest at: shown to be changed, saved only on the click */
const USUAL_HR_REST = 60;
/** The load is recalculated by a job that starts a minute after the save */
const RECALCULATED_AFTER_MS = [90_000, 180_000];

interface P {
  /** The athlete on screen: nothing is shown on someone else's page */
  athleteId?: number;
  className?: string;
}

/**
 * Shown where the load would be, to an athlete whose max or resting heart
 * rate is missing: without both, no load and no form. Proposes the max their
 * sessions show, and saves nothing before they confirm. A value already
 * there, theirs or their coach's, is neither shown nor touched.
 */
export function HeartRateSetup({ athleteId, className }: P) {
  const id = useId();
  const queryClient = useQueryClient();
  const { data: me } = useGetMyAthleteQuery();
  const own = athleteId === undefined || me?.athleteId === athleteId;
  const { data: metrics } = useGetLatestMetricsQuery();
  const needsMax = metrics !== undefined && !metrics[METRIC_TYPE.HR_MAX];
  const needsRest = metrics !== undefined && !metrics[METRIC_TYPE.HR_REST];
  const { data: suggestion } = useHeartRateSuggestionQuery(
    undefined,
    own && needsMax,
  );
  const createMetric = useCreateMetricMutation();
  const [typedMax, setTypedMax] = useState<string>();
  const [typedRest, setTypedRest] = useState<string>();

  if (!own || !(needsMax || needsRest)) return null;

  const max = typedMax ?? String(suggestion?.hrMax ?? '');
  const rest = typedRest ?? String(USUAL_HR_REST);
  const maxValue = needsMax
    ? Number(max)
    : (metrics?.[METRIC_TYPE.HR_MAX]?.value ?? 0);
  const restValue = needsRest
    ? Number(rest)
    : (metrics?.[METRIC_TYPE.HR_REST]?.value ?? 0);
  const valid =
    isMetricValueAllowed(METRIC_TYPE.HR_MAX, maxValue) &&
    isMetricValueAllowed(METRIC_TYPE.HR_REST, restValue) &&
    restValue < maxValue;

  const save = async () => {
    try {
      if (needsMax) {
        await createMetric.mutateAsync({
          body: { type: METRIC_TYPE.HR_MAX, value: maxValue, date: new Date() },
        });
      }
      if (needsRest) {
        await createMetric.mutateAsync({
          body: {
            type: METRIC_TYPE.HR_REST,
            value: restValue,
            date: new Date(),
          },
        });
      }
      toast.success(m.hr_setup_saved());
      // Read again once the job is through: nothing else would, this card
      // is gone and the queries stay fresh for minutes
      for (const delay of RECALCULATED_AFTER_MS) {
        setTimeout(
          () => void invalidateMetricDependentQueries(queryClient),
          delay,
        );
      }
    } catch {
      toast.error(m.hr_setup_failed());
    }
  };

  const proposed = needsMax && Boolean(suggestion?.hrMax);

  return (
    <section
      data-hr-setup
      className={cn('rounded-xl bg-muted px-4 py-3', className)}
    >
      <p className="text-sm font-medium text-pretty">
        {proposed && suggestion?.hrMax
          ? m.hr_setup_suggestion({
              sessions: suggestion.sessions,
              hrMax: suggestion.hrMax,
            })
          : m.hr_setup_missing()}
      </p>
      {needsMax && !proposed && (
        <p className="mt-0.5 text-xs text-pretty text-muted-foreground">
          {m.hr_setup_max_tip()}
        </p>
      )}
      {needsRest && (
        <p className="mt-0.5 text-xs text-pretty text-muted-foreground">
          {m.hr_setup_hint()}
        </p>
      )}
      <form
        className="mt-3 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {needsMax && (
          <div className="space-y-1">
            <Label htmlFor={`${id}-max`}>{m.hr_setup_max()}</Label>
            <Input
              id={`${id}-max`}
              className="h-11 w-24 bg-background md:h-9"
              inputMode="numeric"
              value={max}
              onChange={(event) => setTypedMax(event.target.value)}
            />
          </div>
        )}
        {needsRest && (
          <div className="space-y-1">
            <Label htmlFor={`${id}-rest`}>{m.hr_setup_rest()}</Label>
            <Input
              id={`${id}-rest`}
              className="h-11 w-24 bg-background md:h-9"
              inputMode="numeric"
              value={rest}
              onChange={(event) => setTypedRest(event.target.value)}
            />
          </div>
        )}
        <Button
          type="submit"
          className="h-11 rounded-full md:h-9"
          disabled={!valid || createMetric.isPending}
        >
          {m.hr_setup_confirm()}
        </Button>
      </form>
    </section>
  );
}
