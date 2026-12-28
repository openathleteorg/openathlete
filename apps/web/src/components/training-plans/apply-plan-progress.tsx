import { Button } from '@/components/ui/button';
import { m } from '@/paraglide/messages';

import type { NotApplied } from './apply-plan-outcome';

interface P {
  /** Athletes the job is through with */
  done: number;
  total: number;
  /** Set once the job ended without a plan for these athletes */
  notApplied: NotApplied[] | null;
  onClose: () => void;
}

export function NotAppliedList({ athletes }: { athletes: NotApplied[] }) {
  return (
    <ul className="space-y-0.5" data-plan-not-applied>
      {athletes.map(({ athleteId, reason }) => (
        <li key={athleteId}>{reason}</li>
      ))}
    </ul>
  );
}

/** A plan on its way to several calendars, then who it did not reach */
export function ApplyPlanProgress({ done, total, notApplied, onClose }: P) {
  return (
    <div className="space-y-4">
      {notApplied ? (
        <div
          role="alert"
          className="max-h-80 space-y-1 overflow-y-auto rounded-lg border border-destructive/50 px-3 py-2.5 text-sm"
        >
          <p className="font-medium">
            {m.training_plans_not_applied_title({
              count: notApplied.length,
              total,
            })}
          </p>
          <NotAppliedList athletes={notApplied} />
          <p className="text-xs text-muted-foreground">
            {notApplied.some(({ missingTargets }) => missingTargets)
              ? m.training_plans_not_applied_hint()
              : m.training_plans_not_applied_check()}
          </p>
        </div>
      ) : (
        <div className="space-y-2" data-plan-progress>
          <p className="text-sm" role="status">
            {m.training_plans_applying({ done, total })}
          </p>
          <div
            role="progressbar"
            aria-label={m.training_plans_applying({ done, total })}
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={done}
            className="h-2 overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full rounded-full bg-primary transition-[width]"
              style={{ width: `${(100 * done) / total}%` }}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            {m.training_plans_applying_hint()}
          </p>
        </div>
      )}
      <div className="flex justify-end">
        <Button type="button" variant="outline" onClick={onClose}>
          {m.ui_close()}
        </Button>
      </div>
    </div>
  );
}
