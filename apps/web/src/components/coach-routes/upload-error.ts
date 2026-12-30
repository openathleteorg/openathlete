import { m } from '@/paraglide/messages';
import { isAxiosError } from 'axios';

import { MAX_COACH_ROUTES } from '@openathlete/shared';

const answer = (error: unknown) =>
  isAxiosError(error) ? error.response : undefined;

/** No further route fits, so the next file will not either */
export const isRouteLimit = (error: unknown) => answer(error)?.status === 409;

/** Why a route was not kept, from the API's answer */
export function coachRouteError(error: unknown): string {
  const { status, data } = answer(error) ?? {};
  if (status === 409) return m.coach_routes_limit({ max: MAX_COACH_ROUTES });
  if (status === 413 || data?.message === 'GPX_LIMIT')
    return m.coach_routes_too_large();
  if (data?.message === 'GPX_INVALID') return m.coach_routes_gpx_invalid();
  return m.coach_routes_save_failed();
}
