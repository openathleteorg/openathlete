// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { NATIVE_SSO_ATTEMPT } from './local-storage';
import {
  NATIVE_SSO_TTL_MS,
  beginNativeSso,
  pkceChallenge,
  takeNativeSso,
} from './native-sso';

vi.mock('@capacitor/browser', () => ({ Browser: { open: vi.fn() } }));

const stored = () =>
  JSON.parse(localStorage.getItem(NATIVE_SSO_ATTEMPT) ?? 'null') as {
    state: string;
    verifier: string;
  } | null;

describe('native single sign-on attempt', () => {
  beforeEach(() => localStorage.clear());

  it('starts with a random state and the S256 challenge of a kept verifier', async () => {
    const { appState, appChallenge } = await beginNativeSso();
    const attempt = stored()!;
    expect(appState).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(attempt.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(attempt.state).toBe(appState);
    expect(attempt.verifier).not.toBe(appState);
    // The same challenge the API computes (node:crypto there)
    expect(appChallenge).toBe(
      createHash('sha256').update(attempt.verifier).digest('base64url'),
    );
    expect(await pkceChallenge(attempt.verifier)).toBe(appChallenge);
  });

  it('gives the verifier back for its own state, once', async () => {
    const { appState } = await beginNativeSso();
    const { verifier } = stored()!;
    expect(takeNativeSso(appState)).toBe(verifier);
    expect(takeNativeSso(appState)).toBeNull();
  });

  it('refuses another state, and spends the attempt anyway', async () => {
    const { appState } = await beginNativeSso();
    expect(takeNativeSso('x'.repeat(43))).toBeNull();
    expect(takeNativeSso(appState)).toBeNull();
  });

  it('refuses a return without a state, or without an attempt', async () => {
    expect(takeNativeSso('x'.repeat(43))).toBeNull();
    await beginNativeSso();
    expect(takeNativeSso(null)).toBeNull();
  });

  it('refuses an attempt older than the API keeps the sign-in', async () => {
    const start = Date.now();
    const { appState } = await beginNativeSso(start);
    expect(takeNativeSso(appState, start + NATIVE_SSO_TTL_MS + 1)).toBeNull();
  });

  it('keeps only the latest attempt', async () => {
    const first = await beginNativeSso();
    const second = await beginNativeSso();
    expect(takeNativeSso(first.appState)).toBeNull();
    await beginNativeSso();
    expect(takeNativeSso(second.appState)).toBeNull();
  });

  it('refuses a damaged attempt', () => {
    localStorage.setItem(NATIVE_SSO_ATTEMPT, '{not json');
    expect(takeNativeSso('x'.repeat(43))).toBeNull();
    localStorage.setItem(
      NATIVE_SSO_ATTEMPT,
      JSON.stringify({ state: 'x'.repeat(43) }),
    );
    expect(takeNativeSso('x'.repeat(43))).toBeNull();
  });
});
