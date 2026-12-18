import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Stateless confirmation tokens for destructive tools.
 *
 * Two-step protocol: the first call previews what would happen and issues a
 * token; the second call must present that token with the exact same ids.
 * The token is an HMAC over (actor, ids, expiry), keyed with a domain-
 * separated derivation of the server secret: nothing is stored, nothing
 * survives its expiry, and a token cannot be replayed against another actor
 * or another set of ids.
 */

/** Domain separation: the confirmation key is not the signing key itself.
 *  Exported for the pinning test — a corrupted placeholder here would be
 *  invisible to round-trip tests (issue/verify share the same keyOf). */
export const TOKEN_KEY_DOMAIN = 'oa:mcp:confirm:v1';

/** How long an issued token stays acceptable */
export const CONFIRM_TOKEN_TTL_MS = 10 * 60 * 1000;

function keyOf(secret: string): Buffer {
  return createHmac('sha256', secret).update(TOKEN_KEY_DOMAIN).digest();
}

/** Ids in canonical form: deduplicated and sorted, so order does not matter */
function canonicalIds(eventIds: number[]): string {
  return [...new Set(eventIds)].sort((a, b) => a - b).join(',');
}

function signatureOf(key: Buffer, body: string): Buffer {
  return createHmac('sha256', key).update(body).digest();
}

/** Issues a token binding one actor to exactly these ids */
export function issueConfirmToken(
  secret: string,
  userId: number,
  eventIds: number[],
  now = Date.now(),
): { token: string; expiresAt: number } {
  const exp = now + CONFIRM_TOKEN_TTL_MS;
  const payload = `${userId}|${canonicalIds(eventIds)}|${exp}`;
  const body = `${exp}.${Buffer.from(payload).toString('base64url')}`;
  return {
    token: `${body}.${signatureOf(keyOf(secret), body).toString('base64url')}`,
    expiresAt: exp,
  };
}

/** Why a token is not acceptable for this actor and these ids, or null */
export function confirmTokenProblem(
  secret: string,
  token: string,
  userId: number,
  eventIds: number[],
  now = Date.now(),
): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return 'malformed';
  const [expRaw, payloadB64, sigB64] = parts;
  const exp = Number(expRaw);
  if (!Number.isInteger(exp) || exp <= 0) return 'malformed';
  const given = Buffer.from(sigB64, 'base64url');
  const expected = signatureOf(keyOf(secret), `${expRaw}.${payloadB64}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return 'not issued by this server';
  }
  if (exp <= now) return 'expired';
  const payload = Buffer.from(payloadB64, 'base64url').toString('utf8');
  const [userRaw, idsRaw, expRaw2] = payload.split('|');
  if (
    userRaw !== String(userId) ||
    expRaw2 !== expRaw ||
    idsRaw !== canonicalIds(eventIds)
  ) {
    return 'for different ids or actor';
  }
  return null;
}
