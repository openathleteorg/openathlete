import { Global, Module, forwardRef } from '@nestjs/common';

import { MonitoringModule } from '../monitoring/monitoring.module';
import { SubscriptionModule } from '../subscription/subscription.module';
import { EmailPreferencesController } from './controllers/email-preferences.controller';
import { ResendWebhookController } from './controllers/resend-webhook.controller';
import { CoachTrialScheduler } from './lifecycle/coach-trial.scheduler';
import { CustomerNoticeScheduler } from './lifecycle/customer-notice.scheduler';
import { InvitationReminderService } from './lifecycle/invitation-reminder.service';
import { LifecycleEmailScheduler } from './lifecycle/lifecycle-email.scheduler';
import { RecordNotificationService } from './records/record-notification.service';
import {
  EmailTransportService,
  NotificationService,
  PushNotificationService,
  TrainingReminderScheduler,
} from './services';
import { MetricThresholdScheduler } from './services/metric-threshold.scheduler';
import { ResendContactsService } from './services/resend-contacts.service';
import { WeeklyEmailService } from './weekly/weekly-email.service';

// Global: account code (sign-up, settings, deletion) keeps Resend contacts in
// step without importing this module
@Global()
@Module({
  imports: [
    forwardRef(() => SubscriptionModule),
    // The coach's Monday email counts the group's state
    forwardRef(() => MonitoringModule),
  ],
  providers: [
    EmailTransportService,
    ResendContactsService,
    NotificationService,
    PushNotificationService,
    TrainingReminderScheduler,
    LifecycleEmailScheduler,
    CoachTrialScheduler,
    CustomerNoticeScheduler,
    MetricThresholdScheduler,
    WeeklyEmailService,
    RecordNotificationService,
    InvitationReminderService,
  ],
  controllers: [EmailPreferencesController, ResendWebhookController],
  exports: [
    EmailTransportService,
    ResendContactsService,
    NotificationService,
    PushNotificationService,
    // Sent from the queue module, which spreads the sending
    WeeklyEmailService,
    // Told after an activity is processed
    RecordNotificationService,
    InvitationReminderService,
  ],
})
export class NotificationModule {}
