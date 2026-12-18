import {
  CONFIRM_TOKEN_TTL_MS,
  TOKEN_KEY_DOMAIN,
  confirmTokenProblem,
  issueConfirmToken,
} from './confirm-token';

const SECRET = 'a-test...ers!';

describe('confirm tokens', () => {
  // A corrupted domain string is invisible to round-trip tests: issue and
  // verify share the same keyOf, so they stay self-consistent on the wrong
  // domain. Pin the exact value so corruption fails loudly.
  it('pins the key-derivation domain', () => {
    expect(TOKEN_KEY_DOMAIN).toBe('oa:mcp:confirm:v1');
  });
  it('accepts the token of a preview for the same actor and ids', () => {
    const { token } = issueConfirmToken(SECRET, 42, [3, 1, 2]);
    expect(confirmTokenProblem(SECRET, token, 42, [1, 2, 3])).toBeNull();
  });

  it('ignores duplicate ids when binding', () => {
    const { token } = issueConfirmToken(SECRET, 42, [1, 2, 2]);
    expect(confirmTokenProblem(SECRET, token, 42, [2, 1])).toBeNull();
  });

  it('refuses ids other than the previewed ones', () => {
    const { token } = issueConfirmToken(SECRET, 42, [1, 2, 3]);
    expect(confirmTokenProblem(SECRET, token, 42, [1, 2, 4])).toBe(
      'for different ids or actor',
    );
  });

  it('refuses another actor', () => {
    const { token } = issueConfirmToken(SECRET, 42, [1]);
    expect(confirmTokenProblem(SECRET, token, 43, [1])).toBe(
      'for different ids or actor',
    );
  });

  it('refuses a token signed with another secret', () => {
    const { token } = issueConfirmToken(SECRET, 42, [1]);
    expect(
      confirmTokenProblem(
        'another-secret-entirely-not-the-same!',
        token,
        42,
        [1],
      ),
    ).toBe('not issued by this server');
  });

  it('refuses a tampered signature', () => {
    const { token } = issueConfirmToken(SECRET, 42, [1]);
    const [exp, payload] = token.split('.');
    const forged = `${exp}.${payload}.${Buffer.from('a-forged-signature-value-here').toString('base64url')}`;
    expect(confirmTokenProblem(SECRET, forged, 42, [1])).toBe(
      'not issued by this server',
    );
  });

  it('refuses an expired token', () => {
    const issued = issueConfirmToken(
      SECRET,
      42,
      [1],
      Date.now() - CONFIRM_TOKEN_TTL_MS - 1000,
    );
    expect(confirmTokenProblem(SECRET, issued.token, 42, [1])).toBe('expired');
  });

  it('accepts a token right up to its expiry', () => {
    const issued = issueConfirmToken(
      SECRET,
      42,
      [1],
      Date.now() - CONFIRM_TOKEN_TTL_MS + 1000,
    );
    expect(confirmTokenProblem(SECRET, issued.token, 42, [1])).toBeNull();
  });

  it('refuses malformed tokens', () => {
    expect(confirmTokenProblem(SECRET, 'nonsense', 42, [1])).toBe('malformed');
    expect(confirmTokenProblem(SECRET, 'a.b', 42, [1])).toBe('malformed');
  });
});
