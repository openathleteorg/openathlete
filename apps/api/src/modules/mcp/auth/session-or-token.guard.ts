import type { Request, Response } from 'express';

import {
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

import { OAuthResource } from '@openathlete/database';
import { GrantScope } from '@openathlete/shared';

import { McpAuthService } from './mcp-auth.service';
import { TOKEN_PREFIX } from './tokens';

/**
 * Accepts the web app's session, or an access token issued for one resource
 * with its scope. A token issued for anything else is refused.
 */
export abstract class SessionOrTokenGuard implements CanActivate {
  private readonly session = new (AuthGuard('jwt'))();

  protected constructor(
    private readonly tokens: McpAuthService,
    private readonly resource: OAuthResource,
    private readonly scope: GrantScope,
    /** WWW-Authenticate of a 401 */
    private readonly challenge: string,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request & { user?: unknown }>();
    const response = http.getResponse<Response>();
    const header = request.headers.authorization;

    if (header?.startsWith(`Bearer ${TOKEN_PREFIX.access}`)) {
      const principal = await this.tokens.authenticate(
        header.slice(7).trim(),
        this.resource,
      );
      if (principal?.scopes.includes(this.scope)) {
        request.user = principal.user;
        return true;
      }
      response.setHeader(
        'WWW-Authenticate',
        `${this.challenge}, error="invalid_token"`,
      );
      throw new UnauthorizedException(
        'The access token is invalid, expired, revoked or not for this API',
      );
    }

    try {
      return (await this.session.canActivate(context)) as boolean;
    } catch (error) {
      response.setHeader('WWW-Authenticate', this.challenge);
      throw error;
    }
  }
}
