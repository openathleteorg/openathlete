import {
  EVENT_TYPE,
  EventTemplate,
  WorkoutStepDto,
  stepsLackPercentageMetric,
} from '@openathlete/shared';

/**
 * A training template with a percentage target that does not name its metric:
 * the API cannot tell which of an athlete's metrics it needs, so the coach
 * has to pick it once before using the template.
 */
export function templateNeedsEdit(template: EventTemplate): boolean {
  const event = template.event;
  if (event?.type !== EVENT_TYPE.TRAINING) return false;
  // Prisma's target type strings are the shared enum's values
  const steps = (event.workout?.steps ?? []) as unknown as WorkoutStepDto[];
  return stepsLackPercentageMetric(steps);
}
