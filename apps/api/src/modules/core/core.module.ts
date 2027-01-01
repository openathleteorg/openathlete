import { Module, forwardRef } from '@nestjs/common';

import { AuthModule } from '../auth';
import { CalendarModule } from '../calendar/calendar.module';
import { OAuthTokensModule } from '../mcp/auth/oauth-tokens.module';
import { MessagesModule } from '../messages/messages.module';
import { MonitoringModule } from '../monitoring/monitoring.module';
import { ProvidersSyncModule } from '../providers-sync/providers-sync.module';
import { QueueModule } from '../queue';
import { SubscriptionModule } from '../subscription/subscription.module';
import { EventController } from './controllers';
import { ActivityDuplicatesController } from './controllers/activity-duplicates.controller';
import { ActivityFeedbackController } from './controllers/activity-feedback.controller';
import { AppleHealthImportController } from './controllers/apple-health-import.controller';
import { AthleteController } from './controllers/athlete.controller';
import { CoachAiAccessController } from './controllers/coach-ai-access.controller';
import { CoachNoteController } from './controllers/coach-note.controller';
import { CoachRouteController } from './controllers/coach-route.controller';
import { CoachController } from './controllers/coach.controller';
import { CycleController } from './controllers/cycle.controller';
import { EquipmentController } from './controllers/equipment.controller';
import { EventTemplateFolderController } from './controllers/event-template-folder.controller';
import { EventTemplateController } from './controllers/event-template.controller';
import { ExerciseController } from './controllers/exercise.controller';
import { InjuryController } from './controllers/injury.controller';
import { ManualFitImportController } from './controllers/manual-fit-import.controller';
import { MenstrualCycleController } from './controllers/menstrual-cycle.controller';
import { MetricController } from './controllers/metric.controller';
import { MonitoringViewController } from './controllers/monitoring-view.controller';
import { RecordController } from './controllers/record.controller';
import { SleepNightController } from './controllers/sleep-night.controller';
import { StatisticsController } from './controllers/statistics.controller';
import { TrainingLoadController } from './controllers/training-load.controller';
import { TrainingPlanController } from './controllers/training-plan.controller';
import { TrainingRouteController } from './controllers/training-route.controller';
import { TrainingZoneController } from './controllers/training-zone.controller';
import { WeatherController } from './controllers/weather.controller';
import { WorkoutBlockController } from './controllers/workout-block.controller';
import { YearReviewController } from './controllers/year-review.controller';
import { ActivityFileParserService } from './helpers/activity-file-parser.service';
import {
  CycleService,
  EventService,
  TrainingPlanService,
  WorkoutService,
} from './services';
import { ActivityCorrectionsService } from './services/activity-corrections.service';
import { ActivityDetailService } from './services/activity-detail.service';
import { ActivityDuplicateService } from './services/activity-duplicate.service';
import { ActivityFeedbackService } from './services/activity-feedback.service';
import { ActivityRecordsService } from './services/activity-records.service';
import { AthleteCalendarExportService } from './services/athlete-calendar-export.service';
import { AthleteSettingsService } from './services/athlete-settings.service';
import { AthleteService } from './services/athlete.service';
import { CalendarFeedService } from './services/calendar-feed.service';
import { CalendarWeatherScheduler } from './services/calendar-weather.scheduler';
import { CalendarWeatherService } from './services/calendar-weather.service';
import { CoachAiAccessService } from './services/coach-ai-access.service';
import { CoachGettingStartedService } from './services/coach-getting-started.service';
import { CoachNoteService } from './services/coach-note.service';
import { CoachRouteService } from './services/coach-route.service';
import { CoachService } from './services/coach.service';
import { ConnectNudgeService } from './services/connect-nudge.service';
import { CustomExerciseService } from './services/custom-exercise.service';
import { DemoAthleteService } from './services/demo-athlete.service';
import { EquipmentService } from './services/equipment.service';
import { EventBatchService } from './services/event-batch.service';
import { EventBulkService } from './services/event-bulk.service';
import { EventSeriesService } from './services/event-series.service';
import { EventTemplateFolderService } from './services/event-template-folder.service';
import { EventTemplateService } from './services/event-template.service';
import { InjuryService } from './services/injury.service';
import { LabTeaserService } from './services/lab-teaser.service';
import { ManualActivityService } from './services/manual-activity.service';
import { ManualFitImportService } from './services/manual-fit-import.service';
import { MenstrualCycleService } from './services/menstrual-cycle.service';
import { MetricThresholdService } from './services/metric-threshold.service';
import { MetricService } from './services/metric.service';
import { MonitoringViewService } from './services/monitoring-view.service';
import { ActivityPipelineService } from './services/pipeline/activity-pipeline.service';
import {
  EquipmentProcessor,
  GapProcessor,
  IntensityProcessor,
  NormalizationProcessor,
  RecordsProcessor,
  TilesProcessor,
  TrainingMatchProcessor,
  WeatherProcessor,
} from './services/pipeline/processors';
import { RecordService } from './services/record.service';
import { RouteRunService } from './services/route-run.service';
import { SleepNightService } from './services/sleep-night.service';
import { StatisticsService } from './services/statistics.service';
import { StrengthSessionService } from './services/strength-session.service';
import { TileExplorerService } from './services/tile-explorer.service';
import { TrainingCheckService } from './services/training-check.service';
import { TrainingLoadService } from './services/training-load.service';
import { TrainingPlanLibraryService } from './services/training-plan-library.service';
import { TrainingRouteService } from './services/training-route.service';
import { TrainingZoneService } from './services/training-zone.service';
import { WbalService } from './services/wbal.service';
import { OpenMeteoWeatherProvider } from './services/weather/providers/openmeteo.provider';
import { WeatherService } from './services/weather/weather.service';
import { WorkoutBlockService } from './services/workout-block.service';
import { YearReviewService } from './services/year-review.service';

@Module({
  imports: [
    AuthModule,
    OAuthTokensModule,
    forwardRef(() => CalendarModule),
    forwardRef(() => MessagesModule),
    forwardRef(() => QueueModule),
    forwardRef(() => ProvidersSyncModule),
    forwardRef(() => SubscriptionModule),
    MonitoringModule,
  ],
  controllers: [
    MonitoringViewController,
    ExerciseController,
    WorkoutBlockController,
    TrainingRouteController,
    CoachRouteController,
    ActivityDuplicatesController,
    ActivityFeedbackController,
    EventController,
    EventTemplateController,
    EventTemplateFolderController,
    AthleteController,
    CoachController,
    CoachAiAccessController,
    StatisticsController,
    YearReviewController,
    RecordController,
    EquipmentController,
    CoachNoteController,
    InjuryController,
    MenstrualCycleController,
    MetricController,
    SleepNightController,
    TrainingZoneController,
    TrainingLoadController,
    CycleController,
    TrainingPlanController,
    ManualFitImportController,
    AppleHealthImportController,
    WeatherController,
  ],
  providers: [
    LabTeaserService,
    CustomExerciseService,
    WorkoutBlockService,
    TrainingRouteService,
    RouteRunService,
    CoachRouteService,
    StrengthSessionService,
    EventService,
    ActivityDuplicateService,
    ManualFitImportService,
    WorkoutService,
    EventTemplateService,
    EventTemplateFolderService,
    AthleteService,
    AthleteSettingsService,
    CoachService,
    CoachGettingStartedService,
    ConnectNudgeService,
    CoachAiAccessService,
    DemoAthleteService,
    AthleteCalendarExportService,
    StatisticsService,
    TileExplorerService,
    TrainingCheckService,
    YearReviewService,
    RecordService,
    WbalService,
    EquipmentService,
    CoachNoteService,
    InjuryService,
    MenstrualCycleService,
    MetricService,
    SleepNightService,
    TrainingZoneService,
    TrainingLoadService,
    MonitoringViewService,
    TrainingPlanService,
    TrainingPlanLibraryService,
    CycleService,
    WeatherService,
    CalendarWeatherService,
    CalendarWeatherScheduler,
    ActivityFeedbackService,
    CalendarFeedService,
    EventBulkService,
    EventBatchService,
    MetricThresholdService,
    EventSeriesService,
    ManualActivityService,
    ActivityCorrectionsService,
    OpenMeteoWeatherProvider,
    ActivityDetailService,
    ActivityFileParserService,
    // Pipeline and processors
    ActivityRecordsService,
    GapProcessor,
    RecordsProcessor,
    WeatherProcessor,
    NormalizationProcessor,
    TrainingMatchProcessor,
    EquipmentProcessor,
    IntensityProcessor,
    TilesProcessor,
    {
      provide: ActivityPipelineService,
      useFactory: (
        equipment: EquipmentProcessor,
        gap: GapProcessor,
        records: RecordsProcessor,
        weather: WeatherProcessor,
        normalization: NormalizationProcessor,
        trainingMatch: TrainingMatchProcessor,
        intensity: IntensityProcessor,
        tiles: TilesProcessor,
      ) =>
        new ActivityPipelineService([
          equipment,
          gap,
          records,
          weather,
          normalization,
          trainingMatch,
          intensity,
          tiles,
        ]),
      inject: [
        EquipmentProcessor,
        GapProcessor,
        RecordsProcessor,
        WeatherProcessor,
        NormalizationProcessor,
        TrainingMatchProcessor,
        IntensityProcessor,
        TilesProcessor,
      ],
    },
  ],
  exports: [
    EventService,
    ActivityDuplicateService,
    ActivityRecordsService,
    ActivityPipelineService,
    GapProcessor,
    IntensityProcessor,
    TilesProcessor,
    NormalizationProcessor,
    ActivityDetailService,
    TrainingLoadService,
    TrainingPlanService,
    // For the plan apply jobs and the MCP server's tools
    TrainingPlanLibraryService,
    CycleService,
    ActivityFileParserService,
    // For the MCP server's tools
    StatisticsService,
    EventBulkService,
    EventBatchService,
    EventSeriesService,
    MetricService,
    SleepNightService,
    RecordService,
    TrainingZoneService,
    CustomExerciseService,
    CoachService,
    CoachNoteService,
    EquipmentService,
    // Recorded files brought by an import from another platform
    ManualFitImportService,
  ],
})
export class CoreModule {}
