import { Module } from '@nestjs/common';

import { AiModule } from '../ai';
import { AuthModule } from '../auth';
import { CoreModule } from '../core/core.module';
import { McpModule } from '../mcp/mcp.module';
import { NotificationModule } from '../notification/notification.module';
import { QueueModule } from '../queue/queue.module';
import { SubscriptionModule } from '../subscription';
import { WebSocketModule } from '../websocket/websocket.module';
import { AIFeaturesController } from './controllers/ai-features.controller';
import { AiInsightController } from './controllers/ai-insight.controller';
import { AiInsightProcessor } from './insights/ai-insight.processor';
import { AiInsightService } from './insights/ai-insight.service';
import { AthleteDigestBuilder } from './insights/builders/athlete-digest.builder';
import { CoachAssistantBuilder } from './insights/builders/coach-assistant.builder';
import { NoteSuggestionsBuilder } from './insights/builders/note-suggestions.builder';
import { PlanImportBuilder } from './insights/builders/plan-import.builder';
import { ReplyDraftBuilder } from './insights/builders/reply-draft.builder';
import { SessionExplanationBuilder } from './insights/builders/session-explanation.builder';
import { WeeklyReviewBuilder } from './insights/builders/weekly-review.builder';
import { INSIGHT_BUILDERS, InsightBuilder } from './insights/insight-builder';
import { WeeklyReviewScheduler } from './insights/weekly-review.scheduler';
import { EventGenerationService } from './services/event-generation.service';
import { EventModificationService } from './services/event-modification.service';

const BUILDERS = [
  WeeklyReviewBuilder,
  SessionExplanationBuilder,
  AthleteDigestBuilder,
  ReplyDraftBuilder,
  NoteSuggestionsBuilder,
  PlanImportBuilder,
  CoachAssistantBuilder,
];

@Module({
  imports: [
    AiModule,
    AuthModule,
    CoreModule,
    NotificationModule,
    // Registers the `ai-insight` queue
    QueueModule,
    // The coach assistant reads through the MCP server's tools
    McpModule,
    SubscriptionModule,
    WebSocketModule,
  ],
  controllers: [AIFeaturesController, AiInsightController],
  providers: [
    EventGenerationService,
    EventModificationService,
    ...BUILDERS,
    {
      provide: INSIGHT_BUILDERS,
      useFactory: (...builders: InsightBuilder[]) => builders,
      inject: BUILDERS,
    },
    AiInsightService,
    // Its unique row is the claim: the API and the worker may both run it
    WeeklyReviewScheduler,
    // process.env: ConfigService is not there when the module is defined
    ...(process.env.ENABLE_ACTIVITY_PROCESSING === 'true'
      ? [AiInsightProcessor]
      : []),
  ],
})
export class AgentModule {}
