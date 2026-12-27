import { AxiosError, type AxiosResponse } from 'axios';
import { describe, expect, it } from 'vitest';

import { waitAfter } from './plan-error';

const refused = (status: number, data?: object) =>
  new AxiosError('', '', undefined, undefined, {
    status,
    data,
  } as AxiosResponse);

describe('waitAfter', () => {
  it('counts down only when waiting helps', () => {
    expect(
      waitAfter(refused(429, { message: 'ROUTING_TOO_FAST', retryAfter: 12 })),
    ).toBe(12);
    // The app's own limit does not say how long
    expect(waitAfter(refused(429))).toBe(60);
    expect(
      waitAfter(refused(429, { message: 'ROUTING_DAY_USED_UP' })),
    ).toBeUndefined();
    expect(waitAfter(refused(503))).toBeUndefined();
    expect(waitAfter(new Error())).toBeUndefined();
  });
});
