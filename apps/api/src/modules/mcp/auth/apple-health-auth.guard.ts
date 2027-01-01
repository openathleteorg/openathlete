import { Injectable } from '@nestjs/common';

import { McpAuthService } from './mcp-auth.service';
import { SessionOrTokenGuard } from './session-or-token.guard';

const HEALTH_SCOPE = 'health:write';

/**
 * The two Apple Health routes accept the app's session, or the token of a
 * device the user let in (see DeviceAccessService): iOS wakes the app in the
 * background, where the session may have expired. Nothing else accepts it.
 */
@Injectable()
export class AppleHealthAuthGuard extends SessionOrTokenGuard {
  constructor(tokens: McpAuthService) {
    super(
      tokens,
      'HEALTH_IMPORT',
      HEALTH_SCOPE,
      `Bearer scope="${HEALTH_SCOPE}"`,
    );
  }
}
