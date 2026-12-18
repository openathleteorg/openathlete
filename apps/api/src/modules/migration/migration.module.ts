import { BullModule } from '@nestjs/bullmq';
import { Module, forwardRef } from '@nestjs/common';

import { CoreModule } from '../core';
import { StorageModule } from '../stored-files/storage.module';
import { MigrationCleanupScheduler } from './migration-cleanup.scheduler';
import { MigrationFilesService } from './migration-files.service';
import { MigrationImporterService } from './migration-importer.service';
import { MigrationController } from './migration.controller';
import { MigrationProcessor } from './migration.processor';
import { MIGRATION_QUEUE, MigrationService } from './migration.service';

/**
 * Bringing a user's data from another platform. The API takes the upload
 * and queues the work; whichever container imports activities runs it.
 */
@Module({
  imports: [
    forwardRef(() => CoreModule),
    StorageModule,
    BullModule.registerQueue({ name: MIGRATION_QUEUE }),
  ],
  controllers: [MigrationController],
  providers: [
    MigrationService,
    MigrationFilesService,
    MigrationImporterService,
    MigrationCleanupScheduler,
    // Note: process.env, as ConfigService is not available at module
    // definition time (same as QueueModule)
    ...(process.env.ENABLE_ACTIVITY_IMPORT === 'true'
      ? [MigrationProcessor]
      : []),
  ],
  exports: [MigrationService, MigrationFilesService],
})
export class MigrationModule {}
