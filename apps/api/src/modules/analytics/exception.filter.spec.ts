import { ArgumentsHost } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';

import { AnalyticsService } from './analytics.service';
import { ExceptionReportingFilter } from './exception.filter';

describe('ExceptionReportingFilter', () => {
  const captureException = jest.fn();
  const filter = new ExceptionReportingFilter({
    captureException,
  } as unknown as AnalyticsService);
  const host = (request: object) =>
    ({
      getType: () => 'http',
      switchToHttp: () => ({ getRequest: () => request }),
    }) as unknown as ArgumentsHost;
  const request = {
    method: 'POST',
    route: { path: '/migration/imports' },
    destroyed: false,
    complete: true,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    // Answering needs a real HTTP adapter
    jest.spyOn(BaseExceptionFilter.prototype, 'catch').mockImplementation();
    jest.spyOn(filter['logger'], 'warn').mockImplementation();
  });

  it('reports what the API did not mean to answer', () => {
    filter.catch(new Error('boom'), host(request));
    expect(captureException).toHaveBeenCalledWith(expect.any(Error), {
      route: '/migration/imports',
      method: 'POST',
      status: 500,
    });
  });

  it('stays quiet when the client cut its upload', () => {
    filter.catch(
      new Error('Request aborted'),
      host({ ...request, destroyed: true, complete: false }),
    );
    expect(captureException).not.toHaveBeenCalled();
  });
});
