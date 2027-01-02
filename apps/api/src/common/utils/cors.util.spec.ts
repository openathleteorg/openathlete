import {
  corsOriginValidator,
  getAllowedOrigins,
  isPublicCorsPath,
} from './cors.util';

describe('allowed origins', () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
  });

  it('accepts the iOS and Android apps whatever CORS_ORIGINS lists', () => {
    process.env.CORS_ORIGINS = 'https://openathlete.example.org';
    expect(getAllowedOrigins()).toEqual([
      'https://openathlete.example.org',
      'capacitor://localhost',
      'https://localhost',
    ]);
    expect(corsOriginValidator('capacitor://localhost')).toBe(true);
    expect(corsOriginValidator('https://evil.example.org')).toBe(false);
  });

  it('accepts APP_URL and the apps when CORS_ORIGINS is unset', () => {
    delete process.env.CORS_ORIGINS;
    process.env.APP_URL = 'https://openathlete.example.org';
    expect(getAllowedOrigins()).toEqual([
      'https://openathlete.example.org',
      'capacitor://localhost',
      'https://localhost',
    ]);
  });
});

describe('public CORS paths', () => {
  it('opens the MCP endpoint, its OAuth routes and discovery documents', () => {
    for (const url of [
      '/mcp',
      '/mcp?x=1',
      '/mcp/files/a-signed-link',
      '/oauth/token',
      '/oauth/register',
      '/oauth/revoke',
      '/.well-known/oauth-protected-resource',
      '/.well-known/oauth-protected-resource/mcp',
      '/.well-known/oauth-authorization-server',
    ]) {
      expect(isPublicCorsPath(url)).toBe(true);
    }
  });

  it("keeps the app's routes, consent included, on its own origins", () => {
    for (const url of [
      '/mcp/connections',
      '/mcp/coaches',
      '/mcp/coaches/12',
      '/mcp/tokens',
      '/mcp/info',
      '/mcpx',
      '/oauth/authorize',
      '/oauth/authorize/details?client_id=a',
      '/event',
      '/auth/login',
    ]) {
      expect(isPublicCorsPath(url)).toBe(false);
    }
  });
});
