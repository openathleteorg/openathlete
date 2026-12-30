import { createHash, timingSafeEqual } from 'node:crypto';

export function matchesWebhookSecret(
  received: string | undefined,
  secret: string | undefined,
): boolean {
  if (!received || !secret) return false;
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(received), digest(secret));
}
