import { Module } from '@nestjs/common';

import { AuthModule } from '../auth';
import { WsJwtAuthGuard } from '../messages/guards/ws-jwt-auth.guard';
import { QueueModule } from '../queue';
import { SubscriptionModule } from '../subscription/subscription.module';
import { WebSocketModule } from '../websocket/websocket.module';
import { WorldProgressController } from './controllers/world-progress.controller';
import { WorldStravaController } from './controllers/world-strava.controller';
import { WorldGateway } from './gateways/world.gateway';
import { WorldProgressService } from './services/world-progress.service';
import { WorldStravaService } from './services/world-strava.service';

@Module({
  imports: [AuthModule, WebSocketModule, SubscriptionModule, QueueModule],
  controllers: [WorldProgressController, WorldStravaController],
  providers: [
    WorldGateway,
    WorldProgressService,
    WorldStravaService,
    WsJwtAuthGuard,
  ],
})
export class WorldModule {}
