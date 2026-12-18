import { describe, expect, it } from 'vitest';

import {
  INVITE_CARD_INTERVAL_MS,
  partnerInviteUrl,
  shouldShowInviteCard,
} from './invite';

describe('shouldShowInviteCard', () => {
  const dismissedAt = new Date(Date.UTC(2026, 11, 9, 8));
  const later = (ms: number) => new Date(dismissedAt.getTime() + ms);

  it('shows the card until it is closed or used', () => {
    expect(shouldShowInviteCard(null, later(0))).toBe(true);
  });

  it('keeps it away for 30 days after', () => {
    expect(shouldShowInviteCard(dismissedAt, later(0))).toBe(false);
    expect(
      shouldShowInviteCard(dismissedAt, later(INVITE_CARD_INTERVAL_MS - 1)),
    ).toBe(false);
  });

  it('brings it back after 30 days, from the date the API sends', () => {
    expect(
      shouldShowInviteCard(
        dismissedAt.toISOString(),
        later(INVITE_CARD_INTERVAL_MS),
      ),
    ).toBe(true);
  });
});

describe('partnerInviteUrl', () => {
  it('carries the partner campaign and the inviter’s code to the website', () => {
    const url = new URL(partnerInviteUrl('https://openathlete.org', 'a_b-12'));
    expect(url.origin).toBe('https://openathlete.org');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      utm_source: 'referral',
      utm_campaign: 'partner',
      oa_inviter: 'a_b-12',
    });
  });

  it('keeps a website path', () => {
    expect(partnerInviteUrl('https://example.org/fr', 'code')).toBe(
      'https://example.org/fr?utm_source=referral&utm_campaign=partner&oa_inviter=code',
    );
  });
});
