import { Job } from 'bullmq';

import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Optional } from '@nestjs/common';

import { AnalyticsService } from 'src/modules/analytics/analytics.service';
import { reportJobFailure } from 'src/modules/analytics/job-failure';

import {
  MIGRATION_QUEUE,
  type MigrationJobData,
  MigrationService,
} from './migration.service';

/**
 * Reads, imports and undoes migrations. Each step records its outcome on
 * the import itself, and the importer skips what an earlier run created,
 * so a retry is harmless.
 */
@Processor(MIGRATION_QUEUE, { concurrency: 1 })
export class MigrationProcessor extends WorkerHost {
  constructor(
    private readonly migration: MigrationService,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {
    super();
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<MigrationJobData>, error: Error) {
    reportJobFailure(this.analytics, job, error);
  }

  async process(job: Job<MigrationJobData>) {
    await this.migration.runJob(job.data);
  }
}
