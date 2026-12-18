import { useGetMyCoachedAthletesQuery } from '@/api/athlete';

import { FEATURES, Feature } from '@openathlete/shared';

import { type FeatureState, useFeature } from './use-feature';

/** Whether the athlete is the demo one the coach added to try the app */
export function useIsDemoAthlete(athleteId: number | undefined): boolean {
  const { data: athletes } = useGetMyCoachedAthletesQuery();
  return Boolean(
    athleteId !== undefined &&
    athletes?.some(
      (athlete) =>
        athlete.athleteId === athleteId && athlete.user?.demoOwnerId != null,
    ),
  );
}

/**
 * A coach tool, on one athlete: the demo athlete is where a coach tries
 * the tools before taking a plan, so a lock opens there (the API agrees:
 * canAsCoach). A build that hides the tool keeps it hidden.
 */
export function useCoachFeatureFor(
  feature: Feature,
  athleteId: number | undefined,
): FeatureState {
  const state = useFeature(feature);
  const demo = useIsDemoAthlete(athleteId);
  return demo && state.locked && FEATURES[feature].perk === 'coachTools'
    ? { ...state, available: true, locked: false }
    : state;
}
