import { Module, forwardRef } from '@nestjs/common';

import { SubscriptionModule } from '../subscription/subscription.module';
import { MonitoringController } from './controllers/monitoring.controller';
import { MonitoringEpisodeService } from './services/monitoring-episode.service';
import { MonitoringScheduler } from './services/monitoring.scheduler';
import { MonitoringService } from './services/monitoring.service';

/** The coach's follow-up of each athlete's state against their own norm */
@Module({
  imports: [forwardRef(() => SubscriptionModule)],
  providers: [MonitoringService, MonitoringEpisodeService, MonitoringScheduler],
  controllers: [MonitoringController],
  exports: [MonitoringService, MonitoringEpisodeService],
})
export class MonitoringModule {}
