import type {
  CoachRouteDto,
  RouteCandidateDto,
  SetTrainingRouteDto,
} from '@openathlete/shared';

/** A run, or a route the user keeps */
export type PickedRoute = RouteCandidateDto | CoachRouteDto;

/** What the API plans it from */
export const routeSource = (route: PickedRoute): SetTrainingRouteDto =>
  'coachRouteId' in route
    ? { coachRouteId: route.coachRouteId }
    : { activityEventId: route.eventId };
