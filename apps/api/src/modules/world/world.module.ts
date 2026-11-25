import { Module } from '@nestjs/common';

import { AuthModule } from '../auth';
import { WsJwtAuthGuard } from '../messages/guards/ws-jwt-auth.guard';
import { SubscriptionModule } from '../subscription/subscription.module';
import { WebSocketModule } from '../websocket/websocket.module';
import { WorldProgressController } from './controllers/world-progress.controller';
import { WorldGateway } from './gateways/world.gateway';
import { WorldProgressService } from './services/world-progress.service';

@Module({
  imports: [AuthModule, WebSocketModule, SubscriptionModule],
  controllers: [WorldProgressController],
  providers: [WorldGateway, WorldProgressService, WsJwtAuthGuard],
})
export class WorldModule {}
