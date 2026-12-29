import { Global, Module } from '@nestjs/common';

import { StreamBucketsService } from '../stored-streams/stream-buckets.service';
import { StreamMoverService } from '../stored-streams/stream-mover.service';
import { ActivityFileExportService } from './activity-file-export.service';
import { ActivityFileService } from './activity-file.service';
import { StorageService } from './storage.service';

/**
 * Global: account deletion and every activity import need the bucket without
 * the files module
 */
@Global()
@Module({
  providers: [
    StorageService,
    ActivityFileService,
    ActivityFileExportService,
    StreamBucketsService,
    StreamMoverService,
  ],
  exports: [
    StorageService,
    ActivityFileService,
    ActivityFileExportService,
    StreamBucketsService,
    StreamMoverService,
  ],
})
export class StorageModule {}
