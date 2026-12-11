import { Module, forwardRef } from '@nestjs/common';

import { CaslAbilityFactory } from '../auth/services/casl-ability.factory';
import { SubscriptionModule } from '../subscription/subscription.module';
import { BulkMeasuresController } from './controllers/bulk-measures.controller';
import {
  AthleteCustomMetricController,
  CustomMetricController,
} from './controllers/custom-metric.controller';
import { MonitoringController } from './controllers/monitoring.controller';
import { StaffReportController } from './controllers/staff-report.controller';
import { BulkMeasuresService } from './services/bulk-measures.service';
import { CustomMetricService } from './services/custom-metric.service';
import { MonitoringEpisodeService } from './services/monitoring-episode.service';
import { MonitoringScheduler } from './services/monitoring.scheduler';
import { MonitoringService } from './services/monitoring.service';
import { StaffReportService } from './services/staff-report.service';

/** The coach's follow-up of each athlete's state against their own norm */
@Module({
  imports: [forwardRef(() => SubscriptionModule)],
  providers: [
    MonitoringService,
    MonitoringEpisodeService,
    MonitoringScheduler,
    CustomMetricService,
    BulkMeasuresService,
    StaffReportService,
    // Stateless: what the abilities of a request come from
    CaslAbilityFactory,
  ],
  controllers: [
    MonitoringController,
    CustomMetricController,
    AthleteCustomMetricController,
    BulkMeasuresController,
    StaffReportController,
  ],
  exports: [
    MonitoringService,
    MonitoringEpisodeService,
    CustomMetricService,
    StaffReportService,
  ],
})
export class MonitoringModule {}
