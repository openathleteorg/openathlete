import { useGetEventQuery, useGetEventStreamQuery } from '@/api/event';
import { isAxiosError } from 'axios';

import { ActivityEvent, ActivityStream } from '@openathlete/shared';

import {
  ACTIVITY_STREAM_KEYS,
  ACTIVITY_STREAM_RESOLUTION,
} from '../event-details/activity-stream-keys';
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
  // A failed refetch can leave cached data in place even after access was
  // revoked. As on the activity page, don't use it for the comparison.
  if (a.isError || b.isError) return { status: 'problem', problem: 'notFound' };
  const problem = comparisonProblem(a.data, b.data);
  if (problem) return { status: 'problem', problem };
  // comparisonProblem found both to be activities
  return {
    status: 'ready',
    a: a.data as ActivityEvent,
    b: b.data as ActivityEvent,
  };
}

export type ComparedStreams =
  | { status: 'pending' }
  | {
      status: 'settled';
      /** Undefined for an activity without streams, such as a manual one */
      a: ActivityStream | undefined;
      b: ActivityStream | undefined;
      /** The sides whose streams failed to load, rather than do not exist */
      failed: { a: boolean; b: boolean };
    };

// A 404 means the activity recorded no streams; anything else, that they
// could not be read this time
export const failedToLoad = (error: unknown) =>
  !!error && !(isAxiosError(error) && error.response?.status === 404);

/**
 * The streams of A and B, at the same resolution and from the same cache as
 * their activity pages, so that both are sampled as finely.
 */
export function useComparedStreams(
  eventId: number,
  otherEventId: number,
  enabled: boolean,
): ComparedStreams {
  const a = useGetEventStreamQuery(
    eventId,
    ACTIVITY_STREAM_RESOLUTION,
    ACTIVITY_STREAM_KEYS,
    enabled,
  );
  const b = useGetEventStreamQuery(
    otherEventId,
    ACTIVITY_STREAM_RESOLUTION,
    ACTIVITY_STREAM_KEYS,
    enabled,
  );
  if (a.isPending || b.isPending) return { status: 'pending' };
  return {
    status: 'settled',
    a: a.isError ? undefined : a.data,
    b: b.isError ? undefined : b.data,
    failed: { a: failedToLoad(a.error), b: failedToLoad(b.error) },
  };
}
