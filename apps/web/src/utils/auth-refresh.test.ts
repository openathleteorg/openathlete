// @vitest-environment jsdom
import axios, { AxiosError } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { refreshFailedTemporarily, refreshToken } from './auth';
import { REFRESH_TOKEN } from './local-storage';

const answered = (status: number) =>
  new AxiosError('Failed', AxiosError.ERR_BAD_RESPONSE, undefined, null, {
    status,
    statusText: '',
    data: {},
    headers: {},
    config: {} as never,
  });

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('refreshToken', () => {
  it('says a refresh refused for now (429, server down, no answer) is not the end', async () => {
    localStorage.setItem(REFRESH_TOKEN, 'r1');
    for (const error of [
      answered(429),
      answered(503),
      new AxiosError('Network Error', AxiosError.ERR_NETWORK),
    ]) {
      vi.spyOn(axios, 'post').mockRejectedValueOnce(error);
      expect(await refreshToken()).toBeNull();
      expect(refreshFailedTemporarily()).toBe(true);
    }
    // The refresh token is kept for the next try
    expect(localStorage.getItem(REFRESH_TOKEN)).toBe('r1');
  });

  it('ends the session only on an answer about the token', async () => {
    localStorage.setItem(REFRESH_TOKEN, 'r1');
    vi.spyOn(axios, 'post').mockRejectedValueOnce(answered(401));
    expect(await refreshToken()).toBeNull();
    expect(refreshFailedTemporarily()).toBe(false);
  });
});
