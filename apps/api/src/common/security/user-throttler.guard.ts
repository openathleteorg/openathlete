import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

type AuthenticatedRequest = {
  ip?: string;
  user?: { userId?: number };
};

/**
 * Rate limits per account rather than per IP, on top of the global per-IP
 * guard: a user switching networks keeps their count. Use it after
 * AuthGuard('jwt'), with @Throttle() naming the limit, so the user is known.
 */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: AuthenticatedRequest): Promise<string> {
    const userId = req.user?.userId;
    return userId === undefined ? (req.ip ?? '') : `user:${userId}`;
  }
}
