import { useGetMyCoachesQuery } from '@/api/athlete';
import { useGetConnectedProvidersQuery } from '@/api/provider/provider.hooks';
import { useDismissed } from '@/components/supporter-perks/use-dismissed';

/**
 * The coach of an athlete who connected no watch yet, null otherwise: an
 * athlete who came for a coach sees first what that coach waits for.
 * Nothing while either list is still loading.
 */
export function coachAwaitingWatch(
  coaches: { firstName: string; lastName: string }[] | undefined,
  providers: unknown[] | undefined,
): string | null {
  const coach = coaches?.[0];
  if (!coach || !providers || providers.length > 0) return null;
  return `${coach.firstName} ${coach.lastName}`.trim();
}

/** The coach to name, and how an athlete without a watch says so */
export function useCoachAwaitingWatch() {
  const { data: coaches } = useGetMyCoachesQuery();
  const { data: providers } = useGetConnectedProvidersQuery();
  // An athlete who trains without a watch is told once, not at every visit
  const { dismissed, dismiss } = useDismissed('coach-awaits-watch', 365);
  return {
    coach: dismissed ? null : coachAwaitingWatch(coaches, providers),
    dismiss,
  };
}
