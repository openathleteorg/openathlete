import { useGetMyAthleteQuery } from '@/api/athlete';
import {
  useCreateMetricMutation,
  useGetLatestMetricsQuery,
} from '@/api/metric';
import { invalidateMetricDependentQueries } from '@/api/metric/metric.keys';
import { useGetPowerEstimationQuery } from '@/api/record';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getDateLocale } from '@/utils/locales';
import { cn } from '@/utils/shadcn';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { toast } from 'sonner';

import { METRIC_TYPE, isMetricValueAllowed } from '@openathlete/shared';

import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';

interface PowerEstimationCardProps {
  athleteId?: number;
  className?: string;
}

/**
 * Suggests CP, W' and Pmax from the athlete's recent cycling bests and lets
 * them confirm those values into their power metrics. Nothing is saved by the
 * suggestion itself: the athlete reviews the pre-filled values and confirms,
 * the same contract as the heart-rate setup card.
 */
export function PowerEstimationCard({
  athleteId,
  className,
}: PowerEstimationCardProps) {
  const id = useId();
  const queryClient = useQueryClient();
  const { data: me } = useGetMyAthleteQuery();
  const own = athleteId === undefined || me?.athleteId === athleteId;
  const { data: estimation } = useGetPowerEstimationQuery(athleteId, {
    enabled: own,
  });
  const { data: latestMetrics } = useGetLatestMetricsQuery(athleteId, {
    enabled: own,
  });
  const createMetric = useCreateMetricMutation();
  const [typedCp, setTypedCp] = useState<string>();
  const [typedWPrime, setTypedWPrime] = useState<string>();
  const [typedPmax, setTypedPmax] = useState<string>();

  const hasSuggestion =
    estimation?.critical != null ||
    estimation?.reserve != null ||
    estimation?.pmax != null;
  if (!own || estimation == null) return null;
  // Review #378: no suggestion (too few or too-close efforts in the window) —
  // prompt the athlete to do a test effort instead of silently disappearing.
  if (!hasSuggestion) {
    return (
      <section
        data-power-estimation
        className={cn(
          'rounded-xl border border-dashed bg-muted px-4 py-3',
          className,
        )}
      >
        <p className="text-sm font-medium text-pretty">
          {m.power_estimation_needs_data_title()}
        </p>
        <p className="mt-1 text-xs text-muted-foreground text-pretty">
          {m.power_estimation_needs_data_message()}
        </p>
      </section>
    );
  }

  const cp = typedCp ?? String(estimation.critical ?? '');
  const wPrime = typedWPrime ?? String(estimation.reserve ?? '');
  const pmax = typedPmax ?? String(estimation.pmax ?? '');
  const cpValue = Number(cp);
  const wPrimeValue = Number(wPrime);
  const pmaxValue = Number(pmax);
  // CP and W' are mandatory and must be strictly positive. Pmax is optional:
  // an athlete with no effort < 60 s in the window gets no Pmax suggestion, and
  // Number('') === 0 would slip through isMetricValueAllowed (PMAX is not in
  // ZERO_MEANS_MISSING) and persist an aberrant 0 W. Review 2.6 blocker.
  const valid =
    cpValue > 0 &&
    wPrimeValue > 0 &&
    isMetricValueAllowed(METRIC_TYPE.CRITICAL_POWER_CYCLING, cpValue) &&
    isMetricValueAllowed(METRIC_TYPE.W_PRIME_CYCLING, wPrimeValue);

  const save = async () => {
    try {
      await createMetric.mutateAsync({
        body: {
          type: METRIC_TYPE.CRITICAL_POWER_CYCLING,
          value: cpValue,
          date: new Date(),
        },
      });
      await createMetric.mutateAsync({
        body: {
          type: METRIC_TYPE.W_PRIME_CYCLING,
          value: wPrimeValue,
          date: new Date(),
        },
      });
      // Only persist Pmax when there is a real, positive value — never a 0 W
      // placeholder when the 90-day window holds no sub-60 s effort.
      if (
        pmaxValue > 0 &&
        isMetricValueAllowed(METRIC_TYPE.PMAX_CYCLING, pmaxValue)
      ) {
        await createMetric.mutateAsync({
          body: {
            type: METRIC_TYPE.PMAX_CYCLING,
            value: pmaxValue,
            date: new Date(),
          },
        });
      }
      toast.success(m.power_estimation_saved());
      for (const delay of [90_000, 180_000]) {
        setTimeout(
          () => void invalidateMetricDependentQueries(queryClient),
          delay,
        );
      }
    } catch {
      toast.error(m.power_estimation_failed());
    }
  };

  const formatDate = (date: string) =>
    new Date(date).toLocaleDateString(getDateLocale(getLocale()), {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  const formatDuration = (seconds: number) =>
    seconds < 60
      ? m.power_estimation_duration_s({ seconds })
      : m.power_estimation_duration_min({ minutes: Math.round(seconds / 60) });
  const currentSegments: string[] = [];
  const cpMetric = latestMetrics?.[METRIC_TYPE.CRITICAL_POWER_CYCLING];
  const wPrimeMetric = latestMetrics?.[METRIC_TYPE.W_PRIME_CYCLING];
  const pmaxMetric = latestMetrics?.[METRIC_TYPE.PMAX_CYCLING];
  if (cpMetric) {
    currentSegments.push(
      `${m.power_estimation_cp()}: ${cpMetric.value} (${formatDate(cpMetric.date)})`,
    );
  }
  if (wPrimeMetric) {
    currentSegments.push(
      `${m.power_estimation_wprime()}: ${wPrimeMetric.value} (${formatDate(wPrimeMetric.date)})`,
    );
  }
  if (pmaxMetric) {
    currentSegments.push(
      `${m.power_estimation_pmax()}: ${pmaxMetric.value} (${formatDate(pmaxMetric.date)})`,
    );
  }

  return (
    <section
      data-power-estimation
      className={cn('rounded-xl bg-muted px-4 py-3', className)}
    >
      <p className="text-sm font-medium text-pretty">
        {m.power_estimation_suggestion({
          efforts: estimation.efforts,
          days: estimation.days,
        })}
      </p>
      {currentSegments.length > 0 && (
        <p className="mt-1 text-xs text-muted-foreground">
          {m.power_estimation_current({ values: currentSegments.join(' · ') })}
        </p>
      )}
      {(estimation.sources.critical.length > 0 ||
        estimation.sources.pmax.length > 0) && (
        <details className="mt-2 text-xs text-muted-foreground">
          <summary className="cursor-pointer select-none">
            {m.power_estimation_sources_title()}
          </summary>
          {estimation.sources.critical.length > 0 && (
            <>
              <p className="mt-1">{m.power_estimation_sources_fit()}</p>
              <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
                {estimation.sources.critical.map((source, index) => (
                  <li key={`fit-${index}`}>
                    {m.power_estimation_source_item({
                      duration: formatDuration(source.duration),
                      power: source.power,
                      date: formatDate(source.date.toISOString()),
                    })}
                  </li>
                ))}
              </ul>
            </>
          )}
          {estimation.sources.pmax.length > 0 && (
            <>
              <p className="mt-2">{m.power_estimation_sources_pmax()}</p>
              <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
                {estimation.sources.pmax.map((source, index) => (
                  <li key={`pmax-${index}`}>
                    {m.power_estimation_source_item({
                      duration: formatDuration(source.duration),
                      power: source.power,
                      date: formatDate(source.date.toISOString()),
                    })}
                  </li>
                ))}
              </ul>
            </>
          )}
        </details>
      )}
      <form
        className="mt-3 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="space-y-1">
          <Label htmlFor={`${id}-cp`}>{m.power_estimation_cp()}</Label>
          <Input
            id={`${id}-cp`}
            className="h-11 w-24 bg-background md:h-9"
            inputMode="numeric"
            value={cp}
            onChange={(event) => setTypedCp(event.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-wprime`}>{m.power_estimation_wprime()}</Label>
          <Input
            id={`${id}-wprime`}
            className="h-11 w-24 bg-background md:h-9"
            inputMode="numeric"
            value={wPrime}
            onChange={(event) => setTypedWPrime(event.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-pmax`}>{m.power_estimation_pmax()}</Label>
          <Input
            id={`${id}-pmax`}
            className="h-11 w-24 bg-background md:h-9"
            inputMode="numeric"
            value={pmax}
            onChange={(event) => setTypedPmax(event.target.value)}
          />
        </div>
        <Button
          type="submit"
          className="h-11 rounded-full md:h-9"
          disabled={!valid || createMetric.isPending}
        >
          {m.power_estimation_confirm()}
        </Button>
      </form>
    </section>
  );
}
