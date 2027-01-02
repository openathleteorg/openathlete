import { Module } from '@nestjs/common';

import { AuthModule } from '../auth';
import { CoreModule } from '../core';
import { MessagesModule } from '../messages/messages.module';
import { DeviceAccessService } from './auth/device-access.service';
import { McpCoachAccessService } from './auth/mcp-coach-access.service';
import { OAuthClientsService } from './auth/oauth-clients.service';
import { OAuthTokensModule } from './auth/oauth-tokens.module';
import { OAuthService } from './auth/oauth.service';
import { DeviceAccessController } from './controllers/device-access.controller';
import { McpConnectionsController } from './controllers/mcp-connections.controller';
import { McpFilesController } from './controllers/mcp-files.controller';
import { McpController } from './controllers/mcp.controller';
import { OAuthController } from './controllers/oauth.controller';
import { WellKnownController } from './controllers/well-known.controller';
import { McpServerFactory } from './server/mcp-server.factory';

/**
 * The MCP server: AI agents (Claude, ChatGPT, Cursor, custom ones) read and
 * plan the training of the user who connected them, through OAuth or a
 * personal token.
 */
@Module({
  imports: [AuthModule, CoreModule, MessagesModule, OAuthTokensModule],
  controllers: [
    // Before McpController: /mcp/connections and /mcp/files must not reach
    // its catch-all
    McpConnectionsController,
    McpFilesController,
    McpController,
    DeviceAccessController,
    OAuthController,
    WellKnownController,
  ],
  providers: [
    DeviceAccessService,
    OAuthClientsService,
    OAuthService,
    McpCoachAccessService,
    McpServerFactory,
  ],
})
export class McpModule {}
