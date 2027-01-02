import { OAuthResource } from '@openathlete/database';
import {
  GrantScope,
  HEALTH_SCOPES,
  IMPORT_SCOPES,
  MCP_SCOPES,
  OAUTH_SCOPES,
  OAuthScope,
} from '@openathlete/shared';

/** The scopes each resource accepts: a token is good for one resource only */
export const RESOURCE_SCOPES = {
  MCP: MCP_SCOPES,
  ACTIVITY_IMPORT: IMPORT_SCOPES,
  HEALTH_IMPORT: HEALTH_SCOPES,
} satisfies Record<OAuthResource, readonly GrantScope[]>;

/** The resources an OAuth client may ask for */
export type ClientResource = Exclude<OAuthResource, 'HEALTH_IMPORT'>;

/**
 * Scopes of a request for a resource: the ones it names, or all of that
 * resource's when it names none. Agents rarely ask for less than everything,
 * and the consent page shows what they get. Null when it names none of the
 * resource's scopes, or a scope of another resource.
 */
export function parseScopes(
  scope: string | undefined,
  resource: ClientResource = 'MCP',
): OAuthScope[] | null {
  const allowed: readonly OAuthScope[] = RESOURCE_SCOPES[resource];
  if (!scope?.trim()) return [...allowed];
  const asked = scope.trim().split(/\s+/);
  if (
    asked.some(
      (value) =>
        (OAUTH_SCOPES as readonly string[]).includes(value) &&
        !(allowed as readonly string[]).includes(value),
    )
  ) {
    return null;
  }
  const known = allowed.filter((value) => asked.includes(value));
  return known.length ? known : null;
}

/** The scopes of a grant that apply to a resource */
export function scopesFor(
  scopes: readonly string[],
  resource: OAuthResource,
): GrantScope[] {
  const allowed: readonly GrantScope[] = RESOURCE_SCOPES[resource];
  return allowed.filter((scope) => scopes.includes(scope));
}
