import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';

import { ActivityFileService } from './activity-file.service';
import { StoredFileService } from './stored-file.service';

@Injectable()
export class FileCleanupScheduler {
  private readonly logger = new Logger(FileCleanupScheduler.name);

  constructor(
    private readonly files: StoredFileService,
    private readonly activityFiles: ActivityFileService,
  ) {}

  /** Idempotent: several containers running it at once is harmless */
  @Cron('25 3 * * *', { timeZone: 'UTC' })
  async deleteUnreferencedImages() {
    try {
      await this.files.deleteUnreferenced();
    } catch (error) {
      this.logger.error('Image cleanup failed', error);
    }
  }

  /** Idempotent too */
  @Cron('35 3 * * *', { timeZone: 'UTC' })
  async deleteOrphanActivityFiles() {
    try {
      await this.activityFiles.deleteOrphans();
    } catch (error) {
      this.logger.error('Activity file cleanup failed', error);
    }
  }

  /** Idempotent too */
  @Cron('45 3 * * *', { timeZone: 'UTC' })
  async deleteExpiredActivityFiles() {
    try {
      await this.activityFiles.deleteExpired();
    } catch (error) {
      this.logger.error('Activity file retention failed', error);
    }
  }
}
