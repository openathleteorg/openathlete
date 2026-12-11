import { Module } from '@nestjs/common';

import { AuthModule } from '../auth';
import { MigrationHelpController } from './migration-help.controller';
import { MigrationHelpService } from './migration-help.service';

@Module({
  imports: [AuthModule],
  controllers: [MigrationHelpController],
  providers: [MigrationHelpService],
})
export class MigrationHelpModule {}
