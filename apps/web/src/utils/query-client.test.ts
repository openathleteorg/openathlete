// @vitest-environment jsdom
import { AxiosError } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PurchaseCancelledError } from './app-store';
import { TemporaryAuthError } from './auth';
import { reportError } from './error-monitoring';
import { reportClientError } from './query-client';

vi.mock('./error-monitoring', () => ({ reportError: vi.fn() }));

describe('reportClientError', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    new AxiosError('Network Error'),
    new TemporaryAuthError(),
    new PurchaseCancelledError(),
  ])('leaves out what is no bug of the client: %s', (error) => {
    reportClientError(error);
    expect(reportError).not.toHaveBeenCalled();
  });

  it('reports the rest', () => {
    const error = new Error('Missing queryFn');
    reportClientError(error);
    expect(reportError).toHaveBeenCalledWith(error);
  });
});
