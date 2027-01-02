import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Download links agents get for an activity's original file. A file does not
 * go through a tool result, which lands in the model's context.
 *
 * Like the confirm tokens, the link is signed and nothing is stored. It stays
 * short, as a model copies it out character by character. It names
 * the access (grant) that asked for it, never the user: whoever opens it has
 * that access checked again, so a revoked agent's links stop at once.
 */
export type FileLink = { eventId: number; grantId: number };

/** Long enough to retry a download, short enough for a link left in a log */
export const FILE_LINK_TTL_MS = 10 * 60 * 1000;

/** Domain separation: no other signature of the server makes a link */
export const FILE_LINK_KEY_DOMAIN = 'oa:mcp:file:v1';

function signatureOf(secret: string, body: string): Buffer {
  const key = createHmac('sha256', secret)
    .update(FILE_LINK_KEY_DOMAIN)
    .digest();
  return createHmac('sha256', key).update(body).digest();
}

export function signFileLink(
  secret: string,
  { eventId, grantId }: FileLink,
  now = Date.now(),
): { token: string; expiresAt: Date } {
  const expiresAt = now + FILE_LINK_TTL_MS;
  const body = `${eventId}.${grantId}.${expiresAt}`;
  return {
    token: `${body}.${signatureOf(secret, body).toString('base64url')}`,
    expiresAt: new Date(expiresAt),
  };
}

/** What the link opens, or null when it is forged, altered or expired */
export function readFileLink(
  secret: string,
  token: string,
  now = Date.now(),
): FileLink | null {
  const end = token.lastIndexOf('.');
  const body = token.slice(0, end);
  const given = Buffer.from(token.slice(end + 1), 'base64url');
  const expected = signatureOf(secret, body);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return null;
  }
  const [eventId, grantId, expiresAt] = body.split('.').map(Number);
  return expiresAt > now ? { eventId, grantId } : null;
}
