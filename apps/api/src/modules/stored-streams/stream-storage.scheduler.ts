import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';

import { StreamBucketsService } from './stream-buckets.service';
import { MoveResult, StreamMoverService } from './stream-mover.service';

/** Runs where activities are processed, on an instance with a bucket */
@Injectable()
export class StreamStorageScheduler {
  private readonly logger = new Logger(StreamStorageScheduler.name);
  private offloading = false;

  constructor(
    private readonly buckets: StreamBucketsService,
    private readonly mover: StreamMoverService,
  ) {}

  /** Over before the nightly backup, which starts at 03:00 */
  @Cron('0 1 * * *', { timeZone: 'UTC' })
  async offload() {
    if (!this.buckets.isEnabled() || this.offloading) return;
    this.offloading = true;
    try {
      const deadline = new Date(Date.now() + 90 * 60_000);
      const result = await this.mover.offload({ deadline });
      this.logger.log(`Recordings moved to the bucket: ${summary(result)}`);
    } catch (error) {
      this.logger.error('Moving recordings to the bucket failed', error);
    } finally {
      this.offloading = false;
    }
  }

  @Cron('*/10 * * * *')
  async collectGarbage() {
    if (!this.buckets.isEnabled()) return;
    try {
      await this.mover.collectGarbage();
    } catch (error) {
      this.logger.error('Deleting old recordings failed', error);
    }
  }

  @Cron('0 6 * * 0', { timeZone: 'UTC' })
  async check() {
    if (!this.buckets.isEnabled()) return;
    const { read, faults } = await this.mover.check(1000);
    if (faults.length)
      this.logger.error(
        `${faults.length} faults in ${read} recordings of the bucket, first: ${faults[0]}`,
      );
    else this.logger.log(`${read} recordings of the bucket checked`);
  }
}

export const summary = ({ moved, changed, failed }: MoveResult): string =>
  `${moved} moved, ${changed} changed meanwhile, ${failed} failed`;
