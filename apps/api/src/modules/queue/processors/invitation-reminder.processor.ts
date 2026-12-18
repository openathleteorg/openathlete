import { Job } from 'bullmq';

import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Optional } from '@nestjs/common';

import { AnalyticsService } from 'src/modules/analytics/analytics.service';
import { reportJobFailure } from 'src/modules/analytics/job-failure';
import {
  InvitationReminderJob,
  InvitationReminderService,
} from 'src/modules/notification/lifecycle/invitation-reminder.service';

/**
 * Sends one invitation reminder. The count on the invitation is the claim
 * that makes a retry safe.
 */
@Processor('invitation-reminder', {
  concurrency: 1,
  limiter: { max: 2, duration: 1000 },
})
export class InvitationReminderProcessor extends WorkerHost {
  constructor(
    private readonly reminders: InvitationReminderService,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {
    super();
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<InvitationReminderJob>, error: Error) {
    reportJobFailure(this.analytics, job, error);
  }

  async process(job: Job<InvitationReminderJob>) {
    return this.reminders.send(
      job.data,
      new Date(),
      job.attemptsMade + 1 >= (job.opts.attempts ?? 1),
    );
  }
}
