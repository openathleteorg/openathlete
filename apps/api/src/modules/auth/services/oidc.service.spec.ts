import { ForbiddenException } from '@nestjs/common';

import { TokenType } from '@openathlete/database';

import { OidcService, pkceChallenge } from './oidc.service';

const claims = jest.fn();
const authorizationCodeGrant = jest.fn();

jest.mock('openid-client', () => ({
  discovery: jest.fn().mockResolvedValue({}),
  None: jest.fn(),
  allowInsecureRequests: jest.fn(),
  randomState: () => 'state',
  randomNonce: () => 'nonce',
  randomPKCECodeVerifier: () => 'verifier',
  calculatePKCECodeChallenge: jest.fn().mockResolvedValue('challenge'),
  buildAuthorizationUrl: (_: unknown, params: Record<string, string>) =>
    new URL(`https://idp.example.org/authorize?${new URLSearchParams(params)}`),
  authorizationCodeGrant: (...args: unknown[]) =>
    authorizationCodeGrant(...args),
}));

const env: Record<string, string | boolean> = {
  OIDC_ISSUER: 'https://idp.example.org',
  OIDC_CLIENT_ID: 'openathlete',
  OIDC_CLIENT_SECRET: 'secret',
  OIDC_AUTO_PROVISION: false,
  JWT_SECRET_KEY: 'test-jwt-secret-at-least-32-characters-long',
  API_PUBLIC_URL: 'https://api.example.org',
  APP_URL: 'https://app.example.org',
};

function setup(overrides: Record<string, string | boolean> = {}) {
  const auth = {
    providerAccount: jest
      .fn()
      .mockResolvedValue({ userId: 3, email: 'ana@example.com' }),
    sessionFor: jest.fn().mockReturnValue({ accessToken: 'a' }),
  };
  const tokens = {
    createToken: jest.fn().mockResolvedValue({ token: 'one-time' }),
    consumeToken: jest.fn(),
  };
  const service = new OidcService(
    { get: (key: string) => ({ ...env, ...overrides })[key] } as never,
    auth as never,
    tokens as never,
  );
  return { service, auth, tokens };
}

const appState = 's'.repeat(43);
const appVerifier = 'v'.repeat(43);
const app = { state: appState, challenge: pkceChallenge(appVerifier) };

async function signIn(
  service: OidcService,
  fromApp?: typeof app,
  invitationToken = 'invite',
) {
  const { url, cookie } = await service.start({
    invitationToken,
    language: 'FR',
    app: fromApp,
  });
  const callback = new URL(service.redirectUri);
  callback.search = 'code=abc&state=state';
  return {
    url: new URL(url),
    result: await service.callback(callback, cookie),
  };
}

describe('OidcService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    authorizationCodeGrant.mockResolvedValue({ claims });
    claims.mockReturnValue({
      email: 'Ana@Example.com',
      email_verified: true,
      given_name: 'Ana',
      family_name: 'Silva',
    });
  });

  it('sends the user to the provider with PKCE', async () => {
    const { service } = setup();
    const { url } = await signIn(service);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe(service.redirectUri);
  });

  it('signs in the account of the verified address', async () => {
    const { service, auth, tokens } = setup();
    const { result } = await signIn(service);
    expect(result).toEqual({ code: 'one-time' });
    expect(authorizationCodeGrant).toHaveBeenCalledWith(
      {},
      expect.any(URL),
      expect.objectContaining({
        pkceCodeVerifier: 'verifier',
        expectedState: 'state',
        expectedNonce: 'nonce',
      }),
    );
    // The invitation and language went through the provider in the cookie
    expect(auth.providerAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'Ana@Example.com',
        firstName: 'Ana',
        lastName: 'Silva',
        invitationToken: 'invite',
        language: 'FR',
      }),
      { autoProvision: false },
    );
    expect(tokens.createToken).toHaveBeenCalledWith(
      { userId: 3 },
      TokenType.OIDC_LOGIN,
    );
  });

  it('lets the provider decide who may sign in with auto-provisioning', async () => {
    const { service, auth } = setup({ OIDC_AUTO_PROVISION: true });
    await signIn(service);
    expect(auth.providerAccount).toHaveBeenCalledWith(expect.anything(), {
      autoProvision: true,
    });
  });

  it('does not refuse an unusable invitation with auto-provisioning', async () => {
    const { service, auth } = setup({ OIDC_AUTO_PROVISION: true });
    expect((await signIn(service, undefined, 'spent')).result).toEqual({
      code: 'one-time',
    });
    expect(auth.providerAccount).toHaveBeenCalledWith(
      expect.objectContaining({ invitationToken: 'spent' }),
      { autoProvision: true },
    );
  });

  it('refuses an address the provider did not verify, even with auto-provisioning', async () => {
    claims.mockReturnValue({ email: 'ana@example.com', email_verified: false });
    const { service, auth } = setup({ OIDC_AUTO_PROVISION: true });
    expect((await signIn(service)).result).toEqual({
      error: 'email_unverified',
    });
    expect(auth.providerAccount).not.toHaveBeenCalled();
  });

  it('refuses a callback without its state cookie', async () => {
    const { service } = setup();
    await expect(
      service.callback(new URL(service.redirectUri), 'forged'),
    ).resolves.toEqual({ error: 'failed' });
    expect(authorizationCodeGrant).not.toHaveBeenCalled();
  });

  it.each([
    ['SIGNUP_CLOSED', 'signup_closed'],
    ['SIGNUP_INVITE_ONLY', 'signup_invite_only'],
  ])('tells the user when sign-up is %s', async (reason, error) => {
    const { service, auth } = setup();
    auth.providerAccount.mockRejectedValue(new ForbiddenException(reason));
    expect((await signIn(service)).result).toEqual({ error });
  });

  it('opens a session for a code once', async () => {
    const { service, auth, tokens } = setup();
    tokens.consumeToken
      .mockResolvedValueOnce({ userId: 3, email: 'ana@example.com' })
      .mockResolvedValueOnce(null);
    await expect(service.exchange('one-time')).resolves.toEqual({
      accessToken: 'a',
    });
    await expect(service.exchange('one-time')).resolves.toBeNull();
    expect(tokens.consumeToken).toHaveBeenCalledWith(
      'one-time',
      TokenType.OIDC_LOGIN,
    );
    expect(auth.sessionFor).toHaveBeenCalledTimes(1);
  });

  describe('from the native app', () => {
    it('gives its state back with a code bound to its challenge', async () => {
      const { service, tokens } = setup();
      const { result } = await signIn(service, app);
      expect(result).toEqual({
        code: expect.stringMatching(/^[0-9a-f-]{36}$/),
        state: appState,
      });
      const { code } = result as { code: string };
      // The code alone, as in the return URL, is not the stored token
      expect(tokens.createToken).toHaveBeenCalledWith(
        { userId: 3 },
        TokenType.OIDC_LOGIN,
        `${code}.${app.challenge}`,
      );
    });

    it('gives its state back with an error too', async () => {
      claims.mockReturnValue({
        email: 'ana@example.com',
        email_verified: false,
      });
      const { service } = setup();
      expect((await signIn(service, app)).result).toEqual({
        error: 'email_unverified',
        state: appState,
      });
    });

    it('gives no state for a sign-in started on the web', async () => {
      const { service } = setup();
      expect((await signIn(service)).result).not.toHaveProperty('state');
    });

    it('takes the state from the signed cookie only', async () => {
      const { service } = setup();
      const { cookie } = await service.start({ app });
      // Another key: a cookie whose app part was changed fails as forged
      const [header, , signature] = cookie.split('.');
      const payload = Buffer.from(
        JSON.stringify({ type: 'oidc-state', app: { ...app, state: 'x' } }),
      ).toString('base64url');
      await expect(
        service.callback(
          new URL(service.redirectUri),
          `${header}.${payload}.${signature}`,
        ),
      ).resolves.toEqual({ error: 'failed' });
    });

    it('exchanges its code with the verifier only', async () => {
      const { service, tokens } = setup();
      tokens.consumeToken.mockResolvedValue(null);
      await service.exchange('one-time', appVerifier);
      expect(tokens.consumeToken).toHaveBeenLastCalledWith(
        `one-time.${app.challenge}`,
        TokenType.OIDC_LOGIN,
      );
      // Without it, or with another one, the lookup misses the bound token
      await service.exchange('one-time');
      expect(tokens.consumeToken).toHaveBeenLastCalledWith(
        'one-time',
        TokenType.OIDC_LOGIN,
      );
      await service.exchange('one-time', 'w'.repeat(43));
      expect(tokens.consumeToken).toHaveBeenLastCalledWith(
        `one-time.${pkceChallenge('w'.repeat(43))}`,
        TokenType.OIDC_LOGIN,
      );
    });
  });

  it('computes the PKCE S256 challenge of RFC 7636', () => {
    // RFC 7636, appendix B
    expect(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });
});
