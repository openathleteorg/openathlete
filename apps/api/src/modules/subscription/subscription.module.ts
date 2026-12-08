import { Module, forwardRef } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { AppleStoreService } from './apple/apple-store.service';
import { AppleNotificationsController } from './controllers/apple-notifications.controller';
import {
  GoogleNotificationsController,
  GooglePlayController,
} from './controllers/google-play.controller';
import { StripeWebhookController } from './controllers/stripe-webhook.controller';
import { SubscriptionController } from './controllers/subscription.controller';
import { TransparencyController } from './controllers/transparency.controller';
import { GooglePlayService } from './google/google-play.service';
import { FeatureAccessGuard } from './guards/feature-access.guard';
import { ClubPlanService } from './services/club-plan.service';
import { FeatureAccessService } from './services/feature-access.service';
import { OncePaymentScheduler } from './services/once-payment.scheduler';
import { StripeService } from './services/stripe.service';
import { SubscriptionService } from './services/subscription.service';
import { SupportCampaignService } from './services/support-campaign.service';
import { TransparencyService } from './services/transparency.service';

@Module({
  imports: [forwardRef(() => AuthModule)],
  controllers: [
    SubscriptionController,
    StripeWebhookController,
    AppleNotificationsController,
    GooglePlayController,
    GoogleNotificationsController,
    TransparencyController,
  ],
  providers: [
    StripeService,
    AppleStoreService,
    GooglePlayService,
    SubscriptionService,
    FeatureAccessService,
    FeatureAccessGuard,
    ClubPlanService,
    TransparencyService,
    SupportCampaignService,
    OncePaymentScheduler,
  ],
  exports: [
    SubscriptionService,
    StripeService,
    FeatureAccessService,
    FeatureAccessGuard,
    ClubPlanService,
    // The Monday email shows the share of the costs the Supporters cover
    TransparencyService,
    SupportCampaignService,
  ],
})
export class SubscriptionModule {}
