import { Module, forwardRef } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';

import { AuthModule } from '../auth';
import { CoreModule } from '../core';
import { QueueModule } from '../queue';
import { ActivityDescriptionController } from './activity-description/activity-description.controller';
import { ActivityDescriptionService } from './activity-description/activity-description.service';
import { CorosAdapter } from './adapters/coros.adapter';
import { GarminAdapter } from './adapters/garmin.adapter';
import { SuuntoAdapter } from './adapters/suunto.adapter';
import { ProviderOAuthController } from './controllers/provider-oauth.controller';
import { ProviderExportService } from './export.service';
import { GarminPersonalClient } from './garmin-personal/garmin-personal-client';
import {
  GarminPersonalController,
  GarminPersonalEnabledGuard,
} from './garmin-personal/garmin-personal-controller';
import { GarminPersonalMetricsController } from './garmin-personal/garmin-personal-metrics-controller';
import { GarminPersonalMetricsService } from './garmin-personal/garmin-personal-metrics-service';
import {
  GarminPersonalProcessor,
  GarminPersonalScheduler,
} from './garmin-personal/garmin-personal-processor';
import { GarminPersonalService } from './garmin-personal/garmin-personal-service';
import {
  Concept2ProviderService,
  CorosProviderService,
  GarminProviderService,
  PolarProviderService,
  StravaProviderService,
  SuuntoProviderService,
} from './providers';
import { ProviderExportScheduler } from './scheduler.service';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    AuthModule,
    forwardRef(() => CoreModule),
    EventEmitterModule,
    forwardRef(() => QueueModule),
  ],
  // Before the OAuth controller, whose :provider routes would catch their paths
  controllers: [
    ActivityDescriptionController,
    GarminPersonalController,
    GarminPersonalMetricsController,
    ProviderOAuthController,
  ],
  providers: [
    GarminPersonalClient,
    GarminPersonalService,
    GarminPersonalMetricsService,
    GarminPersonalEnabledGuard,
    ...(process.env.GARMIN_PERSONAL_API_ENABLED === 'true' &&
    process.env.ENABLE_ACTIVITY_IMPORT === 'true'
      ? [GarminPersonalProcessor, GarminPersonalScheduler]
      : []),
    GarminAdapter,
    SuuntoAdapter,
    CorosAdapter,
    ProviderExportService,
    ProviderExportScheduler,
    StravaProviderService,
    GarminProviderService,
    SuuntoProviderService,
    CorosProviderService,
    PolarProviderService,
    Concept2ProviderService,
    ActivityDescriptionService,
  ],
  exports: [
    ActivityDescriptionService,
    ProviderExportService,
    StravaProviderService,
    GarminProviderService,
    SuuntoProviderService,
    CorosProviderService,
    PolarProviderService,
    Concept2ProviderService,
  ],
})
export class ProvidersSyncModule {}
