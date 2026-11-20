import { Module } from '@nestjs/common';

import { AuthModule } from '../auth';
import { WsJwtAuthGuard } from '../messages/guards/ws-jwt-auth.guard';
import { WebSocketModule } from '../websocket/websocket.module';
import { WorldGateway } from './gateways/world.gateway';

@Module({
  imports: [AuthModule, WebSocketModule],
  providers: [WorldGateway, WsJwtAuthGuard],
})
export class WorldModule {}
