import { Module } from '@nestjs/common';

import { ActivityImportAuthGuard } from './activity-import-auth.guard';
import { AppleHealthAuthGuard } from './apple-health-auth.guard';
import { McpAuthService } from './mcp-auth.service';

/**
 * Checks access tokens for the APIs that accept them: the MCP module, and
 * the activity import API and Apple Health routes of the core module. Only
 * depends on the database, so both can import it.
 */
@Module({
  providers: [McpAuthService, ActivityImportAuthGuard, AppleHealthAuthGuard],
  exports: [McpAuthService, ActivityImportAuthGuard, AppleHealthAuthGuard],
})
export class OAuthTokensModule {}
