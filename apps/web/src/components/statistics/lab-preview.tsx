import { useLabTeaserQuery } from '@/api/statistics';
import { useFeature } from '@/hooks/use-feature';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { Units } from '@/utils/units';

import {
  Feature,
  LabTeaserDto,
  SPORT_CONFIG,
  SPORT_TYPE,
  formatSpeed,
  formatSpeedUnit,
} from '@openathlete/shared';

import { LockedPanel } from '../supporter-perks/locks';
import { MetricTile } from '../ui/metric-tile';
import { LabSampleChart } from './lab-sample-chart';

type Teaser = NonNullable<LabTeaserDto>;

const AXIS_LABELS: Record<Teaser['axis'], () => string> = {
  climb: m.statistics_profile_climb,
  descent: m.statistics_profile_descent,
  critical: m.statistics_profile_critical,
  cost: m.statistics_profile_cost,
};

/** The figure as the Lab's profile shows it */
function display(teaser: Teaser, sport: SPORT_TYPE, units: Units) {
  switch (teaser.axis) {
    case 'climb':
    case 'descent':
      return {
        value: `${units.elevation(teaser.value)}`,
        unit: units.verticalSpeedLabel,
      };
    case 'critical': {
      if (teaser.unit === 'power') {
        return { value: `${Math.round(teaser.value)}`, unit: 'W' };
      }
      const speedUnit = units.speedUnit(SPORT_CONFIG[sport].speedUnit);
      return {
        value: formatSpeed(teaser.value, speedUnit, getLocale()),
        unit: formatSpeedUnit(speedUnit),
      };
    }
    case 'cost':
      return { value: `${Math.round(teaser.value)}`, unit: m.bpm() };
  }
}

/** The capacity that progressed the most: a real figure of the athlete */
function TeaserTile({ teaser, sport }: { teaser: Teaser; sport: SPORT_TYPE }) {
  const units = useUnits();
  const change = new Intl.NumberFormat(getLocale(), {
    signDisplay: 'always',
    maximumFractionDigits: 1,
    minimumFractionDigits: 1,
  }).format(teaser.change);
  return (
    <MetricTile
      className="max-w-xs bg-background"
      label={AXIS_LABELS[teaser.axis]()}
      caption={m.lab_teaser_progress({ change })}
      {...display(teaser, sport, units)}
    />
  );
}

interface P {
  athleteId: number;
  sport: SPORT_TYPE | null;
}

/**
 * What a non-Supporter sees in the Lab: their capacity that progressed the
 * most, a blurred glimpse of the Lab's charts, and the thank-you
 */
export function LabPreview({ athleteId, sport }: P) {
  const { locked } = useFeature(Feature.LAB);
  const { data: teaser } = useLabTeaserQuery(athleteId, sport, locked);
  return (
    <div className="space-y-4" data-lab-preview>
      <LockedPanel
        feature={Feature.LAB}
        place="statistics_lab"
        preview={
          teaser && sport ? (
            <TeaserTile teaser={teaser} sport={sport} />
          ) : undefined
        }
      />
      <div
        aria-hidden
        className="pointer-events-none grid gap-4 select-none md:grid-cols-2"
      >
        {([0, 1] as const).map((variant) => (
          <div
            key={variant}
            className="space-y-3 rounded-xl border p-4 opacity-70 blur-[3px]"
          >
            <div className="h-3 w-1/3 rounded-full bg-muted-foreground/30" />
            <LabSampleChart variant={variant} />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The one Lab card of the overview: a figure of the athlete, the way to the
 * Lab, closable for 30 days
 */
export function LabOverviewCard({
  athleteId,
  sport,
  onOpen,
}: P & { onOpen: () => void }) {
  const { locked } = useFeature(Feature.LAB);
  const { data: teaser } = useLabTeaserQuery(athleteId, sport, locked);
  if (!locked || !teaser || !sport) return null;
  return (
    <LockedPanel
      feature={Feature.LAB}
      place="statistics_overview"
      dismissible
      preview={<TeaserTile teaser={teaser} sport={sport} />}
      secondary={{ label: m.lab_overview_open(), onClick: onOpen }}
    />
  );
}
