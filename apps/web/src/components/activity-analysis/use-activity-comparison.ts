import { useGetEventQuery } from '@/api/event';

import { ActivityEvent } from '@openathlete/shared';

import { ComparisonProblem, comparisonProblem } from './activity-comparison';

export type ActivityComparison =
  | { status: 'pending' }
  | { status: 'problem'; problem: ComparisonProblem }
  | { status: 'ready'; a: ActivityEvent; b: ActivityEvent };

/**
 * Activity A and activity B, from the same cache as their own pages, once
 * both are read and can be compared.
 */
export function useActivityComparison(
  eventId: number,
  otherEventId: number,
): ActivityComparison {
  const a = useGetEventQuery(eventId, { retry: false });
  const b = useGetEventQuery(otherEventId, { retry: false });

  if (a.isPending || b.isPending) return { status: 'pending' };
  const problem = comparisonProblem(a.data, b.data);
  if (problem) return { status: 'problem', problem };
  // comparisonProblem found both to be activities
  return {
    status: 'ready',
    a: a.data as ActivityEvent,
    b: b.data as ActivityEvent,
  };
}
