import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

import {
  UPLOAD_TOKEN_FORMAT,
  bearerUploadToken,
  hashUploadToken,
} from './activity-upload-token';
import { ACTIVITY_WEBHOOK_UPLOAD_PATH } from './payload-limits';

type TrackedRequest = {
  method?: string;
  params?: { token?: string };
  ip?: string;
  path?: string;
  route?: { path: string };
  headers?: Record<string, string | string[] | undefined>;
};

/** Shared senders can have multiple credentials behind the same IP. */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: TrackedRequest): Promise<string> {
    const authorization = req.headers?.authorization;
    const route = req.route?.path;
    if (
      req.method === 'POST' &&
      (route === ACTIVITY_WEBHOOK_UPLOAD_PATH ||
        route === `${ACTIVITY_WEBHOOK_UPLOAD_PATH}/:token`)
    ) {
      const token = req.params?.token ?? bearerUploadToken(authorization);
      if (token && UPLOAD_TOKEN_FORMAT.test(token))
        return `activity-upload:${hashUploadToken(token)}`;
    }
    if (
      req.path === '/mcp' &&
      typeof authorization === 'string' &&
      authorization.startsWith('Bearer ')
    ) {
      return `mcp:${createHash('sha256').update(authorization).digest('hex')}`;
    }
    return req.ip ?? '';
  }
}
