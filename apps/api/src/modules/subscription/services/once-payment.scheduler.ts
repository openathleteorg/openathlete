import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';

import {
  AnalyticsService,
  stableUuid,
} from 'src/modules/analytics/analytics.service';

import { billingEventProperties } from '../subscription-events';
import { StripeService } from './stripe.service';
import { SubscriptionService } from './subscription.service';

/**
 * Ends the one-time Supporter payments whose months ran out. Nothing renews
 * them and Stripe sends no event when they end: the rights stop with the
 * period by themselves, this settles the status and tells the funnels.
 */
@Injectable()
export class OncePaymentScheduler {
  private readonly logger = new Logger(OncePaymentScheduler.name);

  constructor(
    private readonly subscriptions: SubscriptionService,
    private readonly stripe: StripeService,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {}

  /** Each row ends once, even when several containers run this together */
  @Cron('35 * * * *')
  async expire(now = new Date()): Promise<number> {
    if (!this.stripe.billingEnabled) return 0;
    try {
      const ended = await this.subscriptions.expireOncePayments(now);
      for (const subscription of ended) {
        this.analytics?.send(
          subscription.userId,
          'subscription_canceled',
          { ...billingEventProperties(subscription), reason: 'expired' },
          {
            // One event per period that ended, whoever sends it
            uuid: stableUuid(
              `once-expired:${subscription.subscriptionId}:${subscription.currentPeriodEnd?.toISOString()}`,
            ),
            set: { plan: 'FREE' },
          },
        );
      }
      if (ended.length > 0) {
        this.logger.log(`Ended ${ended.length} one-time Supporter payments`);
      }
      return ended.length;
    } catch (error) {
      this.logger.error('Ending one-time payments failed', error);
      return 0;
    }
  }
}
