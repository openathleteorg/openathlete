import { Module, forwardRef } from '@nestjs/common';

import { CaslAbilityFactory } from '../auth/services/casl-ability.factory';
import { SubscriptionModule } from '../subscription/subscription.module';
import { BulkMeasuresController } from './controllers/bulk-measures.controller';
import {
  AthleteCustomMetricController,
  CustomMetricController,
} from './controllers/custom-metric.controller';
import { MonitoringController } from './controllers/monitoring.controller';
import { BulkMeasuresService } from './services/bulk-measures.service';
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
    BulkMeasuresService,
    // Stateless: what the abilities of a request come from
    CaslAbilityFactory,
  ],
  controllers: [
    MonitoringController,
    CustomMetricController,
    AthleteCustomMetricController,
    BulkMeasuresController,
  ],
  exports: [MonitoringService, MonitoringEpisodeService, CustomMetricService],
})
export class MonitoringModule {}
