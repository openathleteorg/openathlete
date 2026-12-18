import { afterEach, describe, expect, it, vi } from 'vitest';

import { isWorldAvailable, isWorldHidden } from './can-ride';

const MAC_CHROME =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';

function browser(userAgent: string, more: Record<string, unknown> = {}) {
  vi.stubGlobal('navigator', { userAgent, maxTouchPoints: 0, ...more });
}

describe('where World shows', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows on a computer, and rides where the browser has Bluetooth', () => {
    browser(MAC_CHROME, { bluetooth: {} });
    expect(isWorldHidden()).toBe(false);
    expect(isWorldAvailable()).toBe(true);
    // Safari and Firefox: shown, with what to use instead
    browser(MAC_CHROME);
    expect(isWorldHidden()).toBe(false);
    expect(isWorldAvailable()).toBe(false);
  });

  it('is hidden on phones and tablets, Bluetooth or not', () => {
    for (const userAgent of [
      'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1',
      'Mozilla/5.0 (Linux; Android 15; SM-X910) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
    ]) {
      browser(userAgent, { bluetooth: {} });
      expect(isWorldHidden(), userAgent).toBe(true);
      expect(isWorldAvailable(), userAgent).toBe(false);
    }
    // An iPad asking for the desktop site says it is a Mac, with fingers
    browser(MAC_CHROME, { maxTouchPoints: 5 });
    expect(isWorldHidden()).toBe(true);
  });
});
