import { z } from 'zod';

/** What planning a route asks openrouteservice for, each with its own limit. */
export const ROUTING_USES = ['directions', 'geocoding', 'snapping'] as const;
export type RoutingUse = (typeof ROUTING_USES)[number];

export const routingQuotaSchema = z.object({
  use: z.enum(ROUTING_USES),
  /** Requests a day; null when the service did not say */
  limit: z.number().int().nonnegative().nullable(),
  remaining: z.number().int().nonnegative().nullable(),
  /** When the full limit is back: 24 hours after the first request */
  resetsAt: z.string().datetime().nullable(),
});
export type RoutingQuota = z.infer<typeof routingQuotaSchema>;

export const saveRoutingKeyDtoSchema = z
  .object({
    // Sent as an HTTP header: visible ASCII only
    apiKey: z
      .string()
      .trim()
      .min(8)
      .max(1024)
      .regex(/^[\x21-\x7e]+$/),
  })
  .strict();
export type SaveRoutingKeyDto = z.infer<typeof saveRoutingKeyDtoSchema>;

export interface RoutingServiceStatusDto {
  /** Routes can only be planned when `connected` */
  state: 'disconnected' | 'connected' | 'key_rejected';
  keyHint: string | null;
  quotas: RoutingQuota[];
  /** When the service last said what is left */
  checkedAt: string | null;
}

/** Seconds to wait when the service does not say how long: its window */
export const ROUTING_WAIT_SECONDS = 60;

/** The limit of the key that was met */
export type RoutingLimit =
  | { per: 'day' }
  /** Seconds until requests are answered again */
  | { per: 'minute'; retryAfter: number };

/** Messages of the errors the app explains. */
export const ROUTING_ERROR = {
  /** 403: the user has no working key */
  keyRequired: 'ROUTING_KEY_REQUIRED',
  /** 400: the service refuses the key being saved */
  keyRejected: 'ROUTING_KEY_REJECTED',
  /** 503: the service does not answer */
  unavailable: 'ROUTING_SERVICE_UNAVAILABLE',
  /** 429: the day's requests of the key are used up */
  exhausted: 'ROUTING_DAY_USED_UP',
  /** 429: too many requests within a minute; `retryAfter` says how long to wait */
  busy: 'ROUTING_TOO_FAST',
  /** 422: no way between the points, or none near one of them */
  noWay: 'ROUTING_NO_WAY',
} as const;
