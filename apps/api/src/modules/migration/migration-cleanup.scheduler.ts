import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';

import { MigrationService } from './migration.service';

@Injectable()
export class MigrationCleanupScheduler {
  private readonly logger = new Logger(MigrationCleanupScheduler.name);

  constructor(private readonly migration: MigrationService) {}

  /** Imports read but never confirmed, in the European morning */
  @Cron('0 8 * * *', { timeZone: 'UTC' })
  async remindUnconfirmed() {
    try {
      const count = await this.migration.remindUnconfirmed();
      if (count) this.logger.log(`Reminded ${count} unconfirmed import(s)`);
    } catch (error) {
      this.logger.error('Migration reminders failed', error);
    }
  }

  /** Uploads are not kept past their time. Idempotent across containers */
  @Cron('40 3 * * *', { timeZone: 'UTC' })
  async deleteExpiredFiles() {
    try {
      const count = await this.migration.deleteExpiredFiles();
      if (count) this.logger.log(`Deleted the uploads of ${count} import(s)`);
    } catch (error) {
      this.logger.error('Migration upload cleanup failed', error);
    }
  }
}
