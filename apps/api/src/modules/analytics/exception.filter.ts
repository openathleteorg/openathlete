import type { Request } from 'express';

import { ArgumentsHost, Catch, HttpException, Logger } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';

import { AnalyticsService } from './analytics.service';

/** Reports what the API did not mean to answer, then answers as Nest would. */
@Catch()
export class ExceptionReportingFilter extends BaseExceptionFilter {
  private readonly logger = new Logger(ExceptionReportingFilter.name);

  constructor(private readonly analytics: AnalyticsService) {
    super();
  }

  override catch(exception: unknown, host: ArgumentsHost) {
    const status =
      exception instanceof HttpException ? exception.getStatus() : 500;
    if (status >= 500 && host.getType() === 'http') {
      const request = host.switchToHttp().getRequest<Request>();
      // The route, not the URL: paths hold ids and query strings hold codes
      const route = (request.route as { path?: string } | undefined)?.path;
      if (request.destroyed && !request.complete) {
        // The client left before sending everything: nobody waits for the
        // answer and nothing failed here. Logged, to count cut uploads
        this.logger.warn(
          `Request cut by the client: ${request.method} ${route}`,
        );
      } else {
        this.analytics.captureException(exception, {
          route,
          method: request.method,
          status,
        });
      }
    }
    super.catch(exception, host);
  }
}
