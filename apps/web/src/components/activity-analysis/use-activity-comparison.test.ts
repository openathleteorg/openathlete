// @vitest-environment jsdom
import { AxiosError, AxiosHeaders } from 'axios';
import { describe, expect, it } from 'vitest';

import { failedToLoad } from './use-activity-comparison';

const httpError = (status: number) =>
  new AxiosError('failed', String(status), undefined, undefined, {
    status,
    statusText: '',
    data: {},
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

describe('failedToLoad', () => {
  it('reads a 404 as an activity without streams', () => {
    expect(failedToLoad(httpError(404))).toBe(false);
    expect(failedToLoad(null)).toBe(false);
  });

  it('reads anything else as streams that could not be loaded', () => {
    expect(failedToLoad(httpError(500))).toBe(true);
    expect(failedToLoad(new AxiosError('offline'))).toBe(true);
  });
});
