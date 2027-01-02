// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { oauthStateKey, openOAuthUrl } from './oauth';

vi.mock('./capacitor', () => ({ isCapacitor: () => false }));

describe('openOAuthUrl', () => {
  const open = vi.fn();
  beforeEach(() => {
    localStorage.clear();
    open.mockReset();
    vi.stubGlobal('open', open);
  });
  const state = () => new URL(open.mock.calls[0][0]).searchParams.get('state');

  it.each(['STRAVA', 'SUUNTO', 'POLAR', 'CONCEPT2'] as const)(
    'sends %s a state to check on the way back',
    async (provider) => {
      await openOAuthUrl('https://provider.test/authorize?a=1', provider);
      expect(state()).toMatch(/^[0-9a-f]{64}$/);
      expect(localStorage.getItem(oauthStateKey(provider))).toBe(state());
    },
  );

  it('leaves Garmin to its PKCE verifier', async () => {
    await openOAuthUrl('https://provider.test/authorize', 'GARMIN');
    expect(state()).toBeNull();
  });
});
