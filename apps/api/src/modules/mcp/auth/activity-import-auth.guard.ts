import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { ApiEnvSchemaType } from '@openathlete/shared';

import { mcpUrls } from '../mcp-urls';
import { McpAuthService } from './mcp-auth.service';
import { SessionOrTokenGuard } from './session-or-token.guard';

const IMPORT_SCOPE = 'activities:import';

/**
 * The activity import API accepts the web app's session, or an OAuth access
 * token issued for this API with the activities:import scope: apps such as
 * Endurain send files on the user's behalf. A token issued for MCP is
 * refused here, as this one is on MCP.
 */
@Injectable()
export class ActivityImportAuthGuard extends SessionOrTokenGuard {
  constructor(
    tokens: McpAuthService,
    config: ConfigService<ApiEnvSchemaType, true>,
  ) {
    super(
      tokens,
      'ACTIVITY_IMPORT',
      IMPORT_SCOPE,
      // Where an app finds how to get a token (RFC 9728 5.1)
      `Bearer resource_metadata="${mcpUrls(config).importResourceMetadata}", scope="${IMPORT_SCOPE}"`,
    );
  }
}
