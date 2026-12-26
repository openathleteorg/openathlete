import { Job } from 'bullmq';

import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger, Optional, forwardRef } from '@nestjs/common';

import { AnalyticsService } from 'src/modules/analytics/analytics.service';
import { reportJobFailure } from 'src/modules/analytics/job-failure';

import { Concept2ProviderService } from '../../providers-sync/providers';
import { Concept2NotificationJobData } from '../queue.service';

@Processor('concept2-notification', { concurrency: 5 })
export class Concept2NotificationProcessor extends WorkerHost {
  private readonly logger = new Logger(Concept2NotificationProcessor.name);

  constructor(
    @Inject(forwardRef(() => Concept2ProviderService))
    private readonly concept2: Concept2ProviderService,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {
    super();
  }

  async process(job: Job<Concept2NotificationJobData>) {
    await this.concept2.processNotification(job.data);
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<Concept2NotificationJobData>, error: Error) {
    reportJobFailure(this.analytics, job, error);
    const message = `Concept2 result ${job.data.resultId} failed for account ${job.data.providerAccountId} (attempt ${job.attemptsMade}): ${error.message}`;
    if (job.attemptsMade >= (job.opts.attempts ?? 1)) {
      this.logger.error(message, error.stack);
    } else {
      this.logger.warn(message);
    }
  }
}
