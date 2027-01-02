import { OAUTH_SCOPES } from '@openathlete/shared';

import { parseScopes, scopesFor } from './scopes';

describe('OAuth scopes per resource', () => {
  it('defaults to every scope of the resource', () => {
    expect(parseScopes(undefined, 'MCP')).toEqual(['read', 'write']);
    expect(parseScopes('', 'ACTIVITY_IMPORT')).toEqual(['activities:import']);
  });

  it("refuses another resource's scope, ignores unknown ones", () => {
    expect(parseScopes('read activities:import', 'MCP')).toBeNull();
    expect(parseScopes('write', 'ACTIVITY_IMPORT')).toBeNull();
    expect(
      parseScopes('activities:import offline_access', 'ACTIVITY_IMPORT'),
    ).toEqual(['activities:import']);
    expect(parseScopes('offline_access', 'ACTIVITY_IMPORT')).toBeNull();
  });

  it("keeps the grant's scopes that apply to a resource", () => {
    const grant = ['read', 'activities:import'];
    expect(scopesFor(grant, 'MCP')).toEqual(['read']);
    expect(scopesFor(grant, 'ACTIVITY_IMPORT')).toEqual(['activities:import']);
    expect(scopesFor(grant, 'HEALTH_IMPORT')).toEqual([]);
  });

  it('never gives a client the scope of devices', () => {
    expect(parseScopes('health:write', 'MCP')).toBeNull();
    expect(parseScopes('health:write', 'ACTIVITY_IMPORT')).toBeNull();
    expect(OAUTH_SCOPES).not.toContain('health:write');
  });
});
