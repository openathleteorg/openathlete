import { m } from '@/paraglide/messages';
import { missingTargetsText } from '@/utils/missing-targets';

import type { TrainingPlanApplyJobStatus } from '@openathlete/shared';

import type { PlanAthlete } from './use-plan-athletes';

/** An athlete an ended job gave no plan to, and why, in words */
export interface NotApplied {
  athleteId: number;
  reason: string;
  /** Metrics or zones the plan needs and this athlete lacks */
  missingTargets: boolean;
}

/**
 * Who has no plan once the job ended: those it refused, and those it did not
 * reach when it failed.
 */
export function notAppliedOf(
  athletes: PlanAthlete[],
  status: TrainingPlanApplyJobStatus,
): NotApplied[] {
  const applied = new Set(status.results.map((result) => result.athleteId));
  return athletes
    .filter(({ athleteId }) => !applied.has(athleteId))
    .map(({ athleteId, name }) => {
      const missing = status.failures.find(
        (failure) => failure.athleteId === athleteId,
      )?.missing;
      return {
        athleteId,
        missingTargets: Boolean(missing?.length),
        reason: missing?.length
          ? missingTargetsText(name, missing)
          : m.training_plans_not_applied_athlete({ athlete: name }),
      };
    });
}
