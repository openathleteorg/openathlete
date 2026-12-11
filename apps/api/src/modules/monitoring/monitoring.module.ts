import { Module, forwardRef } from '@nestjs/common';

import { SubscriptionModule } from '../subscription/subscription.module';
import {
  AthleteCustomMetricController,
  CustomMetricController,
} from './controllers/custom-metric.controller';
import { MonitoringController } from './controllers/monitoring.controller';
import { CustomMetricService } from './services/custom-metric.service';
import { MonitoringEpisodeService } from './services/monitoring-episode.service';
import { MonitoringScheduler } from './services/monitoring.scheduler';
import { MonitoringService } from './services/monitoring.service';

/** The coach's follow-up of each athlete's state against their own norm */
@Module({
  imports: [forwardRef(() => SubscriptionModule)],
  providers: [
    MonitoringService,
    MonitoringEpisodeService,
    MonitoringScheduler,
    CustomMetricService,
  ],
  controllers: [
    MonitoringController,
    CustomMetricController,
    AthleteCustomMetricController,
  ],
  exports: [MonitoringService, MonitoringEpisodeService, CustomMetricService],
})
export class MonitoringModule {}
