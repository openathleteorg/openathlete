import { m } from '@/paraglide/messages';
import { isAxiosError } from 'axios';

import { ROUTING_ERROR, ROUTING_WAIT_SECONDS } from '@openathlete/shared';

/**
 * Seconds to wait after too many requests in a minute, the app's own limit
 * included; undefined when waiting does not help
 */
export function waitAfter(error: unknown): number | undefined {
  const response = isAxiosError(error) ? error.response : undefined;
  if (
    response?.status !== 429 ||
    response.data?.message === ROUTING_ERROR.exhausted
  )
    return undefined;
  const { retryAfter } = response.data ?? {};
  return typeof retryAfter === 'number' ? retryAfter : ROUTING_WAIT_SECONDS;
}

/** Why the service did not plan, in words of someone who runs */
export function planError(error: unknown): string {
  const response = isAxiosError(error) ? error.response : undefined;
  switch (response?.data?.message) {
    case ROUTING_ERROR.noWay:
      return m.route_plan_error_no_way();
    case ROUTING_ERROR.exhausted:
      return m.route_plan_error_day();
    case ROUTING_ERROR.keyRequired:
      return m.route_key_no_longer_accepted();
    case ROUTING_ERROR.unavailable:
      return m.route_key_unavailable();
  }
  // Also the app's own limit
  if (response?.status === 429) return m.route_plan_error_fast();
  return m.route_key_failed();
}
