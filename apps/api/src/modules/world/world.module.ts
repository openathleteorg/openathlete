import { Module } from '@nestjs/common';

import { AuthModule } from '../auth';
import { WsJwtAuthGuard } from '../messages/guards/ws-jwt-auth.guard';
import { WebSocketModule } from '../websocket/websocket.module';
import { WorldProgressController } from './controllers/world-progress.controller';
import { WorldGateway } from './gateways/world.gateway';
import { WorldProgressService } from './services/world-progress.service';

@Module({
  imports: [AuthModule, WebSocketModule],
  controllers: [WorldProgressController],
  providers: [WorldGateway, WorldProgressService, WsJwtAuthGuard],
})
export class WorldModule {}
