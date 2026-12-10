import { Module } from '@nestjs/common';

import { AuthModule } from '../auth';
import { CoachSearchController } from './coach-search.controller';
import { CoachSearchService } from './coach-search.service';

@Module({
  imports: [AuthModule],
  controllers: [CoachSearchController],
  providers: [CoachSearchService],
})
export class CoachSearchModule {}
