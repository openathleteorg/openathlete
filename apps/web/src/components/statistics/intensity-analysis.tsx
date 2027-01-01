import { useStatisticsIntensityQuery } from '@/api/statistics';
import { m } from '@/paraglide/messages';
import { formatNumber, formatPercent } from '@/utils/number-format';
import { subWeeks } from 'date-fns';
import { useMemo, useState } from 'react';

import { SPORT_TYPE, SportGroup } from '@openathlete/shared';

import { Card, CardContent } from '../ui/card';
import { SkeletonChart } from '../ui/skeleton';
import {
  REFERENCE_DISTRIBUTIONS,
  analyzeIntensity,
  getDistributionDifference,
} from './intensity-analysis-utils';
import type {
  IntensityAnalysis,
  IntensityPeriod,
  ZoneDistribution,
} from './intensity-analysis.types';
import { periodShares } from './intensity-data';
import { SegmentTabs } from './statistics-tabs';

/** A domain of the intensity chart: its colour and its (translated) label */
interface Domain {
  readonly color: string;
  readonly label: () => string;
}

interface Props {
  athleteId: number;
  sport: SPORT_TYPE | null;
  group: SportGroup | null;
  endDate: Date;
  /** The domains of the chart above, in Z1 / Z2 / Z3 order */
  domains: readonly Domain[];
}

const PERIODS: IntensityPeriod[] = [4, 8, 12];

const MODEL_LABELS = {
  POLARIZED: m.statistics_intensity_model_polarized,
  PYRAMIDAL: m.statistics_intensity_model_pyramidal,
  THRESHOLD: m.statistics_intensity_model_threshold,
  INVERTED_PYRAMIDAL: m.statistics_intensity_model_inverted_pyramidal,
  MIXED: m.statistics_intensity_model_mixed,
} as const;

/** What a shape means: a description, never a recommendation */
const MODEL_DESCRIPTIONS = {
  POLARIZED: m.statistics_intensity_model_description_polarized,
  PYRAMIDAL: m.statistics_intensity_model_description_pyramidal,
  THRESHOLD: m.statistics_intensity_model_description_threshold,
  INVERTED_PYRAMIDAL:
    m.statistics_intensity_model_description_inverted_pyramidal,
  MIXED: m.statistics_intensity_model_description_mixed,
} as const;

const POLARIZATION_LABELS = {
  POLARIZED: m.statistics_intensity_pi_polarized,
  NON_POLARIZED: m.statistics_intensity_pi_non_polarized,
  UNDEFINED: m.statistics_intensity_pi_undefined,
} as const;

const shares = ({ z1, z2, z3 }: ZoneDistribution) => [z1, z2, z3];

const rounded = (distribution: ZoneDistribution) =>
  shares(distribution)
    .map((value) => Math.round(value))
    .join(' / ');

const signed = (value: number) => {
  const whole = Math.round(value);
  return whole > 0 ? `+${whole}` : `${whole}`;
};

function DistributionRow({
  label,
  distribution,
  domains,
  gap,
}: {
  label: string;
  distribution: ZoneDistribution;
  domains: readonly Domain[];
  gap?: ZoneDistribution;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
        <span className="font-medium">{label}</span>
        <span className="tabular-nums text-muted-foreground">
          {rounded(distribution)}
        </span>
      </div>

      <div className="flex h-5 w-full overflow-hidden rounded-full bg-muted">
        {shares(distribution).map((value, index) => (
          <div
            key={index}
            style={{
              width: `${Math.max(0, Math.min(100, value))}%`,
              backgroundColor: domains[index]?.color,
            }}
            title={`${domains[index]?.label()}: ${formatPercent(value / 100, { decimals: 1 })}`}
          />
        ))}
      </div>

      {gap && (
        <p className="text-xs tabular-nums text-muted-foreground">
          {m.statistics_intensity_gap({
            gap: shares(gap).map(signed).join(' / '),
          })}
        </p>
      )}
    </div>
  );
}

function Analysis({
  analysis,
  domains,
}: {
  analysis: IntensityAnalysis;
  domains: readonly Domain[];
}) {
  const { distribution, model, polarizationIndex } = analysis;

  const references = [
    {
      label: m.statistics_intensity_reference_polarized(),
      distribution: REFERENCE_DISTRIBUTIONS.polarized,
    },
    {
      label: m.statistics_intensity_reference_pyramidal(),
      distribution: REFERENCE_DISTRIBUTIONS.pyramidal,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <p className="text-lg font-semibold tabular-nums">
          {m.statistics_intensity_analysis_summary({
            model: MODEL_LABELS[model](),
            distribution: rounded(distribution),
          })}
        </p>
        <p className="text-sm text-muted-foreground">
          {MODEL_DESCRIPTIONS[model]()}
        </p>
      </div>

      <div className="space-y-4">
        <DistributionRow
          label={m.statistics_intensity_actual()}
          distribution={distribution}
          domains={domains}
        />

        {references.map((reference) => (
          <DistributionRow
            key={reference.label}
            label={reference.label}
            distribution={reference.distribution}
            domains={domains}
            gap={getDistributionDifference(
              distribution,
              reference.distribution,
            )}
          />
        ))}

        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {domains.map(({ color, label }) => (
            <span key={color} className="flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-sm"
                style={{ backgroundColor: color }}
              />
              <span className="text-muted-foreground">{label()}</span>
            </span>
          ))}
        </div>

        <p className="text-xs leading-relaxed text-muted-foreground">
          {m.statistics_intensity_references_note()}
        </p>
      </div>

      <div className="rounded-lg bg-muted/40 p-3">
        <p className="text-xs text-muted-foreground">
          {m.statistics_intensity_pi_title()}
        </p>

        {polarizationIndex !== null && (
          <p className="mt-1 text-xl font-semibold tabular-nums">
            {formatNumber(polarizationIndex, 2)}
          </p>
        )}

        <p className="mt-1 text-xs text-muted-foreground">
          {POLARIZATION_LABELS[analysis.polarizationClassification]()}
        </p>
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground">
        {m.statistics_intensity_zones_note()}
      </p>
    </div>
  );
}

/**
 * Describes the intensity distribution of the last 4, 8 or 12 weeks: shape,
 * shares next to two reference examples, and polarization index. It states
 * what the distribution is, not what to change.
 */
export function IntensityAnalysisSection({
  athleteId,
  sport,
  group,
  endDate,
  domains,
}: Props) {
  const [weeks, setWeeks] = useState<IntensityPeriod>(8);

  const from = useMemo(() => subWeeks(endDate, weeks), [endDate, weeks]);

  const { data } = useStatisticsIntensityQuery(
    {
      athleteId,
      from,
      to: endDate,
      sport: sport ?? undefined,
      group: group ?? undefined,
    },
    true,
  );

  const analysis = useMemo(
    () => (data ? analyzeIntensity(periodShares(data)) : null),
    [data],
  );

  return (
    <Card className="gap-0 py-0" data-intensity-analysis>
      <CardContent className="space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-medium">
            {m.statistics_intensity_analysis_title()}
          </p>

          <SegmentTabs
            secondary
            label={m.statistics_intensity_analysis_period()}
            value={weeks}
            onChange={setWeeks}
            items={PERIODS.map((value) => ({
              id: value,
              label: () =>
                m.statistics_intensity_analysis_weeks({ weeks: value }),
            }))}
          />
        </div>

        {!data ? (
          <SkeletonChart className="h-[200px] rounded-xl" />
        ) : !analysis ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {m.statistics_intensity_empty()}
          </p>
        ) : (
          <Analysis analysis={analysis} domains={domains} />
        )}
      </CardContent>
    </Card>
  );
}
