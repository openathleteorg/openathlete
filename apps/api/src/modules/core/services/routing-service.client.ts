import axios, { type AxiosRequestConfig } from 'axios';

import { Injectable } from '@nestjs/common';

import {
  ROUTING_USES,
  ROUTING_WAIT_SECONDS,
  type RoutingUse,
} from '@openathlete/shared';

const BASE_URL = 'https://api.heigit.org';
const TIMEOUT_MS = 10_000;
/** A long route takes the service longer, and its answer is larger */
const ROUTE_TIMEOUT_MS = 30_000;
const MAX_ANSWER_BYTES = 8 * 1024 * 1024;

/** The smallest request of each use, on a public place. */
const PROBES: Record<RoutingUse, AxiosRequestConfig> = {
  directions: {
    method: 'GET',
    url: '/openrouteservice/v2/directions/foot-walking',
    params: { start: '8.681495,49.41461', end: '8.682,49.4148' },
  },
  geocoding: {
    method: 'GET',
    url: '/pelias/v1/search',
    params: { text: 'Heidelberg', size: 1 },
  },
  snapping: {
    method: 'POST',
    url: '/openrouteservice/v2/snap/foot-walking/json',
    data: { locations: [[8.681495, 49.41461]], radius: 300 },
  },
};

export type RoutingCheck = {
  use: RoutingUse;
  /**
   * `answered`: what is left is known, when the headers were there.
   * `exhausted`: the day's requests are used up.
   * `busy`: too many in a minute, which says nothing about the day.
   * `refused`: it found nothing for this request, such as no way nearby.
   */
  outcome:
    'answered' | 'exhausted' | 'busy' | 'rejected' | 'refused' | 'unavailable';
  limit: number | null;
  remaining: number | null;
  resetsAt: string | null;
  /** Seconds to wait; only when `busy` */
  retryAfter?: number;
};

function count(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

/**
 * Seconds until a minute's limit is over. The reset may be that of the day,
 * hours away: then it is not about this.
 */
function waitOf(headers: Record<string, unknown>, reset: number | null) {
  const wait =
    count(headers['retry-after']) ??
    (reset ? reset - Math.floor(Date.now() / 1000) : 0);
  return wait > 0 && wait <= ROUTING_WAIT_SECONDS ? wait : ROUTING_WAIT_SECONDS;
}

/** Reads one answer of the service: what is left is only in its headers. */
export function readRoutingAnswer(
  use: RoutingUse,
  status: number,
  headers: Record<string, unknown>,
  data: unknown,
): RoutingCheck {
  const reset = count(headers['x-ratelimit-reset']);
  const check = {
    use,
    limit: count(headers['x-ratelimit-limit']),
    remaining: count(headers['x-ratelimit-remaining']),
    // Unix time in seconds, far below the largest date
    resetsAt:
      reset && reset < 1e11 ? new Date(reset * 1000).toISOString() : null,
  };
  if (status === 429) {
    return { ...check, outcome: 'busy', retryAfter: waitOf(headers, reset) };
  }
  if (status === 401) return { ...check, outcome: 'rejected' };
  if (status === 403) {
    // The same status for a wrong key and for a used up day
    return /quota/i.test(JSON.stringify(data) ?? '')
      ? { ...check, remaining: 0, outcome: 'exhausted' }
      : { ...check, outcome: 'rejected' };
  }
  // 400 and 404 are about the points sent, not about the service
  if (status === 400 || status === 404) return { ...check, outcome: 'refused' };
  return {
    ...check,
    outcome: status >= 200 && status < 300 ? 'answered' : 'unavailable',
  };
}

/** openrouteservice, called on a user's own key. */
@Injectable()
export class RoutingServiceClient {
  /**
   * Asks what is left for every use. The service has no endpoint for it, so
   * each check costs one request of that use.
   */
  check(apiKey: string): Promise<RoutingCheck[]> {
    return Promise.all(ROUTING_USES.map((use) => this.probe(use, apiKey)));
  }

  private async probe(use: RoutingUse, apiKey: string): Promise<RoutingCheck> {
    const { check } = await this.request(use, PROBES[use], apiKey, TIMEOUT_MS);
    // Nothing is wrong with the probe's place: the service has a problem
    return check.outcome === 'refused'
      ? { ...check, outcome: 'unavailable' }
      : check;
  }

  /** One request, and what its answer says about the key. */
  async request(
    use: RoutingUse,
    config: AxiosRequestConfig,
    apiKey: string,
    timeout = ROUTE_TIMEOUT_MS,
  ): Promise<{ check: RoutingCheck; data: unknown }> {
    try {
      const response = await axios.request({
        ...config,
        baseURL: BASE_URL,
        headers: { Authorization: apiKey },
        timeout,
        maxRedirects: 0,
        maxContentLength: MAX_ANSWER_BYTES,
        validateStatus: () => true,
      });
      return {
        check: readRoutingAnswer(
          use,
          response.status,
          response.headers,
          response.data,
        ),
        data: response.data,
      };
    } catch {
      // Never passed on: an Axios error carries the request, key included
      return {
        check: {
          use,
          outcome: 'unavailable',
          limit: null,
          remaining: null,
          resetsAt: null,
        },
        data: null,
      };
    }
  }
}
