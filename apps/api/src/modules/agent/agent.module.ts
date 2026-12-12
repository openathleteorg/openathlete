import { Module } from '@nestjs/common';

import { AiModule } from '../ai';
import { AuthModule } from '../auth';
import { CoreModule } from '../core/core.module';
import { McpModule } from '../mcp/mcp.module';
import { SubscriptionModule } from '../subscription';
import { WebSocketModule } from '../websocket/websocket.module';
import { AIFeaturesController } from './controllers/ai-features.controller';
import { CoachAssistantController } from './controllers/coach-assistant.controller';
import { CoachAssistantService } from './services/coach-assistant.service';
import { EventGenerationService } from './services/event-generation.service';
import { EventModificationService } from './services/event-modification.service';

@Module({
  imports: [
    AiModule,
    AuthModule,
    CoreModule,
    // The coach assistant reads through the MCP server's tools
    McpModule,
    SubscriptionModule,
    WebSocketModule,
  ],
  controllers: [AIFeaturesController, CoachAssistantController],
  providers: [
    CoachAssistantService,
    EventGenerationService,
    EventModificationService,
  ],
})
export class AgentModule {}
