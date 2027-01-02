import {
  FILE_LINK_KEY_DOMAIN,
  FILE_LINK_TTL_MS,
  readFileLink,
  signFileLink,
} from './file-link';

const SECRET = 'a-secret-of-the-instance';
const NOW = Date.UTC(2027, 0, 2, 12);
const link = { eventId: 7, grantId: 3 };

describe('file links', () => {
  const { token, expiresAt } = signFileLink(SECRET, link, NOW);

  it('opens what it was signed for, until it expires', () => {
    expect(readFileLink(SECRET, token, NOW)).toEqual(link);
    expect(expiresAt.getTime()).toBe(NOW + FILE_LINK_TTL_MS);
    expect(readFileLink(SECRET, token, expiresAt.getTime() - 1)).toEqual(link);
    expect(readFileLink(SECRET, token, expiresAt.getTime())).toBeNull();
  });

  it.each([
    ['another activity', token.replace(/^7/, '8')],
    ['another access', token.replace('7.3.', '7.4.')],
    ['a later expiry', token.replace(String(expiresAt.getTime()), '9e15')],
    ['no signature', token.slice(0, token.lastIndexOf('.') + 1)],
    ['nothing', ''],
  ])('refuses a link changed to %s', (_, changed) => {
    expect(changed).not.toBe(token);
    expect(readFileLink(SECRET, changed, NOW)).toBeNull();
  });

  // Signing and reading share the constant: a broken one would go unseen
  it('pins the key domain', () => {
    expect(FILE_LINK_KEY_DOMAIN).toBe('oa:mcp:file:v1');
  });

  it('refuses a link of another instance', () => {
    expect(readFileLink('another-secret', token, NOW)).toBeNull();
  });
});
