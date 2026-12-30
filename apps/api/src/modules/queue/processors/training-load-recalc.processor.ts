import { Job } from 'bullmq';

import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Optional, forwardRef } from '@nestjs/common';

import { AnalyticsService } from 'src/modules/analytics/analytics.service';
import { reportJobFailure } from 'src/modules/analytics/job-failure';

import { TrainingLoadService } from '../../core/services/training-load.service';
import { TrainingLoadRecalcJobData } from '../queue.service';

/**
 * Computes the training load of every activity of an athlete again — TRIMP
 * after their HR max or resting HR changed, POWER_TSS after their FTP changed
 * (#256) — and the load of the sessions they still have to do. Each value is
 * overwritten, so a retry is safe.
 */
@Processor('training-load-recalc', { concurrency: 1 })
export class TrainingLoadRecalcProcessor extends WorkerHost {
  constructor(
    @Inject(forwardRef(() => TrainingLoadService))
    private readonly trainingLoad: TrainingLoadService,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {
    super();
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<TrainingLoadRecalcJobData>, error: Error) {
    reportJobFailure(this.analytics, job, error);
  }

  async process(job: Job<TrainingLoadRecalcJobData>) {
    if (job.data.powerTss) {
      return this.trainingLoad.recalculateAthletePowerTss(job.data.athleteId);
    }
    return this.trainingLoad.recalculateAthleteTrimp(job.data.athleteId, {
      plannedOnly: job.data.plannedOnly,
    });
  }
}
