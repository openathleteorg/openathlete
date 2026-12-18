import { OIDC_APP_RETURN_URL } from '@openathlete/shared';

import { OidcController, startQuerySchema } from './oidc.controller';

const secret = 'a'.repeat(43);

function setup(result: Record<string, string>) {
  const oidc = {
    redirectUri: 'https://api.example.org/auth/oidc/callback',
    cookiePath: '/auth/oidc',
    secureCookie: true,
    callback: jest.fn().mockResolvedValue(result),
  };
  const config = { get: () => 'https://app.example.org' };
  const res = {
    clearCookie: jest.fn().mockReturnThis(),
    redirect: jest.fn(),
  };
  const controller = new OidcController(oidc as never, config as never);
  const req = { headers: {}, originalUrl: '/auth/oidc/callback?code=x' };
  return { controller, res, req };
}

const redirectedTo = (res: { redirect: jest.Mock }) =>
  new URL(res.redirect.mock.calls[0][1] as string);

describe('OidcController', () => {
  it('sends a sign-in started in the app back to its URL scheme', async () => {
    const { controller, res, req } = setup({ code: 'c', state: secret });
    await controller.callback(req as never, res as never);
    const target = redirectedTo(res);
    expect(`${target.protocol}//${target.host}${target.pathname}`).toBe(
      OIDC_APP_RETURN_URL,
    );
    // In the fragment: never in a query string a log could keep
    expect(target.search).toBe('');
    expect(new URLSearchParams(target.hash.slice(1)).get('state')).toBe(secret);
  });

  it('sends a web sign-in back to the web app', async () => {
    const { controller, res, req } = setup({ code: 'c' });
    await controller.callback(req as never, res as never);
    expect(redirectedTo(res).href).toBe(
      'https://app.example.org/auth/sso#code=c',
    );
  });

  it('takes the app state and challenge together, as base64url', () => {
    expect(
      startQuerySchema.safeParse({ appState: secret, appChallenge: secret })
        .success,
    ).toBe(true);
    expect(startQuerySchema.safeParse({ appState: secret }).success).toBe(
      false,
    );
    expect(startQuerySchema.safeParse({ appChallenge: secret }).success).toBe(
      false,
    );
    expect(
      startQuerySchema.safeParse({ appState: 'short', appChallenge: secret })
        .success,
    ).toBe(false);
    expect(startQuerySchema.safeParse({}).success).toBe(true);
  });
});
