import { Global, Module } from '@nestjs/common';

import { ActivityFileService } from './activity-file.service';
import { StorageService } from './storage.service';

/**
 * Global: account deletion and every activity import need the bucket without
 * the files module
 */
@Global()
@Module({
  providers: [StorageService, ActivityFileService],
  exports: [StorageService, ActivityFileService],
})
export class StorageModule {}
