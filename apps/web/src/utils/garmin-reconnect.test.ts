import type { ConnectedProvider } from '@/api/provider/provider.api';
import { describe, expect, it, vi } from 'vitest';

import { garminReconnectText } from './garmin-reconnect';

vi.mock('@/paraglide/messages', () => ({
  m: {
    garmin_reconnect_text: () => 'reconnect',
    garmin_reconnect_text_until: ({ date }: { date: string }) =>
      `reconnect before ${date}`,
  },
}));
vi.mock('@/paraglide/runtime', () => ({ getLocale: () => 'en' }));

const account = (overrides: Partial<ConnectedProvider>) =>
  ({
    provider: 'GARMIN',
    needsReconnect: false,
    reconnectBy: null,
    ...overrides,
  }) as ConnectedProvider;

describe('garminReconnectText', () => {
  it('says nothing to those it does not concern', () => {
    expect(garminReconnectText(undefined)).toBeNull();
    expect(garminReconnectText([account({})])).toBeNull();
    expect(
      garminReconnectText([
        account({ provider: 'STRAVA', needsReconnect: true }),
      ]),
    ).toBeNull();
  });

  it('gives the last day as the calendar has it, wherever the reader is', () => {
    expect(
      garminReconnectText([
        account({ needsReconnect: true, reconnectBy: '2027-01-31' }),
      ]),
    ).toBe('reconnect before January 31, 2027');
  });

  it('asks without a date when the instance set none', () => {
    expect(garminReconnectText([account({ needsReconnect: true })])).toBe(
      'reconnect',
    );
  });
});
