import { m } from '@/paraglide/messages';

import type { TrainingPlanApplyPreview } from '@openathlete/shared';

import { formatDateKey } from './plan-format';

const names = (items: { name: string }[]) =>
  items.map((item) => item.name).join(', ');

const rangeOf = (preview: TrainingPlanApplyPreview) =>
  m.training_plans_preview_range({
    start: formatDateKey(preview.startDate),
    end: formatDateKey(preview.endDate),
  });

/** What the plan adds to a calendar, and what it meets there */
function linesOf(preview: TrainingPlanApplyPreview): string[] {
  return [
    m.training_plans_preview_sessions({ count: preview.sessions }),
    preview.skipped > 0 &&
      m.training_plans_preview_skipped({ count: preview.skipped }),
    preview.conflicts.length > 0 &&
      m.training_plans_preview_conflicts({ count: preview.conflicts.length }),
    preview.races.length > 0 &&
      m.training_plans_preview_races({ names: names(preview.races) }),
    preview.periods.length > 0 &&
      m.training_plans_preview_periods({ names: names(preview.periods) }),
    preview.overlappingPlans.length > 0 &&
      m.training_plans_preview_overlap({
        names: names(preview.overlappingPlans),
      }),
  ].filter((line) => line !== false);
}

/** What applying would do to one calendar, before anything changes */
export function ApplyPlanPreview({
  preview,
}: {
  preview: TrainingPlanApplyPreview;
}) {
  return (
    <ul
      data-plan-preview
      className="space-y-1 rounded-lg border bg-card p-3 text-sm"
    >
      {[rangeOf(preview), ...linesOf(preview)].map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

/** The same for each athlete picked: the days are theirs in common */
export function ApplyPlanPreviewList({
  previews,
}: {
  previews: TrainingPlanApplyPreview[];
}) {
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">{rangeOf(previews[0])}</p>
      <ul
        data-plan-preview
        className="max-h-80 divide-y overflow-y-auto rounded-lg border bg-card"
      >
        {previews.map((preview) => (
          <li
            key={preview.athleteId}
            data-plan-preview-athlete={preview.athleteId}
            className="space-y-1 px-3 py-2.5 text-sm"
          >
            <p className="font-medium">{preview.athleteName}</p>
            {linesOf(preview).map((line) => (
              <p key={line} className="text-xs text-muted-foreground">
                {line}
              </p>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}
