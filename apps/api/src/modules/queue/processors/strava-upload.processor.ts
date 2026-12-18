import { isAxiosError } from 'axios';
import { Job, UnrecoverableError } from 'bullmq';

import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger, Optional, forwardRef } from '@nestjs/common';

import { AnalyticsService } from 'src/modules/analytics/analytics.service';
import { reportJobFailure } from 'src/modules/analytics/job-failure';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  StravaProviderService,
  hasStravaWriteScope,
} from '../../providers-sync/providers/strava.provider.service';
import { StravaUploadJobData } from '../queue.service';

export type StravaUploadResult = 'sent' | 'duplicate' | 'disabled';

/**
 * Sends a ride recorded in World to the athlete's Strava. Strava refuses
 * the same file twice, so a retry never makes a second activity. The copy
 * Strava then announces by webhook is the ride OpenAthlete already holds:
 * the import recognises it and saves nothing more.
 */
@Processor('strava-upload', { concurrency: 2 })
export class StravaUploadProcessor extends WorkerHost {
  private readonly logger = new Logger(StravaUploadProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => StravaProviderService))
    private readonly strava: StravaProviderService,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {
    super();
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<StravaUploadJobData>, error: Error) {
    reportJobFailure(this.analytics, job, error);
  }

  async process(job: Job<StravaUploadJobData>) {
    return { result: await this.upload(job.data) };
  }

  async upload(data: StravaUploadJobData): Promise<StravaUploadResult> {
    const account = await this.prisma.providerAccount.findUnique({
      where: { providerAccountId: data.providerAccountId },
    });
    // Disconnected, or the right to write withdrawn, since it was queued
    if (
      !account ||
      account.status !== 'active' ||
      !hasStravaWriteScope(account.scopes)
    ) {
      return 'disabled';
    }
    try {
      const result = await this.strava.uploadVirtualRide(account, {
        bytes: Buffer.from(data.fit, 'base64'),
        name: data.name,
        externalId: data.externalId,
      });
      this.logger.log(
        `World ride ${data.externalId} ${result === 'sent' ? 'sent to' : 'already on'} Strava`,
      );
      return result;
    } catch (error) {
      const status = isAxiosError(error) ? error.response?.status : undefined;
      // Refused for good: write access revoked, or a file Strava cannot read
      if (status === 400 || status === 401 || status === 403) {
        throw new UnrecoverableError(
          `Strava refused the World ride ${data.externalId} (HTTP ${status})`,
        );
      }
      throw error;
    }
  }
}
