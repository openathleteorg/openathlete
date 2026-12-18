import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  getApiBaseUrl,
  getDefaultApiBaseUrl,
  purchaseChannel,
  setPlayStoreEnabled,
  storeChannel,
} from './capacitor';

const platform = vi.hoisted(() => ({ name: 'web' }));
vi.mock('@capacitor/core', () => ({
  Capacitor: {
    getPlatform: () => platform.name,
    isNativePlatform: () => platform.name !== 'web',
  },
}));

function withMetaUrl(content: string | null) {
  vi.stubGlobal('document', {
    querySelector: () =>
      content === null ? null : { getAttribute: () => content },
  });
}

describe('getApiBaseUrl', () => {
  afterEach(() => {
    platform.name = 'web';
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('prefers the URL injected into index.html at container start', () => {
    withMetaUrl('https://api.example.org');
    vi.stubEnv('VITE_API_BASE_URL', '__OPENATHLETE_API_BASE_URL__');

    expect(getApiBaseUrl()).toBe('https://api.example.org');
  });

  it('falls back to the build-time URL when nothing was injected', () => {
    withMetaUrl('%VITE_API_BASE_URL%');
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.openathlete.org');

    expect(getApiBaseUrl()).toBe('https://api.openathlete.org');
  });

  it('never returns the Docker placeholder', () => {
    withMetaUrl('__OPENATHLETE_API_BASE_URL__');
    vi.stubEnv('VITE_API_BASE_URL', '__OPENATHLETE_API_BASE_URL__');

    expect(getApiBaseUrl()).toBe('http://localhost:3000');
  });

  it('uses the selected server in the native app ahead of the build URL', () => {
    platform.name = 'ios';
    vi.stubGlobal('localStorage', {
      getItem: () => 'https://train.example.org/api',
    });
    withMetaUrl('https://api.openathlete.org');
    expect(getDefaultApiBaseUrl()).toBe('https://api.openathlete.org');
    expect(getApiBaseUrl()).toBe('https://train.example.org/api');
  });

  it('uses a self-hosted native build URL as its default', () => {
    platform.name = 'android';
    vi.stubGlobal('localStorage', { getItem: () => null });
    withMetaUrl('%VITE_API_BASE_URL%');
    vi.stubEnv('VITE_API_BASE_URL', 'https://train.example.org/api');

    expect(getDefaultApiBaseUrl()).toBe('https://train.example.org/api');
    expect(getApiBaseUrl()).toBe('https://train.example.org/api');
  });
});

describe('purchaseChannel', () => {
  afterEach(() => {
    platform.name = 'web';
    setPlayStoreEnabled(false);
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('sells through Stripe on the web', () => {
    expect(purchaseChannel()).toBe('stripe');
    expect(storeChannel()).toBeNull();
  });

  it('sells through the App Store in the iOS app, whatever the build flag', () => {
    platform.name = 'ios';
    vi.stubEnv('VITE_DISABLE_PAYMENTS', 'true');
    expect(purchaseChannel()).toBe('app-store');
  });

  it('sells nothing in the Android app until the instance takes Google Play purchases', () => {
    platform.name = 'android';
    expect(purchaseChannel()).toBeNull();
    expect(storeChannel()).toBeNull();
  });

  it('sells through Google Play in the Android app once the instance says it can', () => {
    platform.name = 'android';
    setPlayStoreEnabled(true);
    expect(purchaseChannel()).toBe('play-store');
    expect(storeChannel()).toBe('play-store');

    // The instance stopped taking them: back to selling nothing
    setPlayStoreEnabled(false);
    expect(purchaseChannel()).toBeNull();
  });

  it('sells nothing in an Android build with payments turned off', () => {
    platform.name = 'android';
    setPlayStoreEnabled(true);
    vi.stubEnv('VITE_DISABLE_PAYMENTS', 'true');
    expect(purchaseChannel()).toBeNull();
  });

  it('remembers what the instance said for the next launch', () => {
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    });

    setPlayStoreEnabled(true);
    expect(stored.get('play_store_enabled')).toBe('true');
    setPlayStoreEnabled(false);
    expect(stored.get('play_store_enabled')).toBe('false');
  });

  it('is a store on iOS, and the web never becomes one', () => {
    setPlayStoreEnabled(true);
    expect(purchaseChannel()).toBe('stripe');
    platform.name = 'ios';
    expect(storeChannel()).toBe('app-store');
  });

  it('sells nothing in a web build with payments turned off', () => {
    vi.stubEnv('VITE_DISABLE_PAYMENTS', 'true');
    expect(purchaseChannel()).toBeNull();
  });
});
