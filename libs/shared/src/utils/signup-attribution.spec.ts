import { describe, expect, it } from 'vitest';

import { readAttribution, storeLink } from './signup-attribution';

const PLAY = 'https://play.google.com/store/apps/details?id=org.openathlete';
const APP_STORE = 'https://apps.apple.com/app/id6756783342';

/** The query of a link or of a referrer, as URLSearchParams reads it */
function query(text: string) {
  const params = new Map(
    text
      .slice(text.indexOf('?') + 1)
      .split('&')
      .map(
        (pair) => pair.split('=').map(decodeURIComponent) as [string, string],
      ),
  );
  return { get: (name: string) => params.get(name) ?? null };
}

describe('storeLink', () => {
  const attribution = {
    utmSource: 'instagram',
    utmCampaign: 'january launch',
    referrer: 'l.instagram.com',
    landingPage: '/fr',
    sitePage: '/fr/mobile',
    inviter: 'abc123',
  };

  it('gives Google Play a referrer the installed app reads back', () => {
    const link = query(storeLink(PLAY, attribution)!);
    expect(link.get('id')).toBe('org.openathlete');
    // What the Play Store hands to the app
    expect(readAttribution(query(link.get('referrer')!))).toEqual(attribution);
  });

  it('names the App Store campaign after the source and the campaign or page', () => {
    const ct = (from: Parameters<typeof storeLink>[1]) =>
      query(storeLink(APP_STORE, from, '123')!).get('ct');
    expect(storeLink(APP_STORE, attribution, '123')).toBe(
      `${APP_STORE}?pt=123&ct=instagram-january-launch&mt=8`,
    );
    expect(ct({ utmSource: 'website', sitePage: '/fr/mobile' })).toBe(
      'website-fr-mobile',
    );
    expect(ct({ utmSource: 'x'.repeat(60), sitePage: '/' })).toHaveLength(40);
  });

  it('replaces the attribution of a link it already attributed', () => {
    const other = { utmSource: 'website', sitePage: '/pricing' };
    expect(storeLink(storeLink(PLAY, attribution)!, other)).toBe(
      storeLink(PLAY, other),
    );
    expect(
      storeLink(storeLink(APP_STORE, attribution, '123')!, other, '123'),
    ).toBe(storeLink(APP_STORE, other, '123'));
  });

  it('leaves alone what it cannot attribute', () => {
    // Apple ignores a campaign without the account's provider token
    expect(storeLink(APP_STORE, { utmSource: 'website' })).toBeNull();
    expect(storeLink(PLAY, {})).toBeNull();
    expect(storeLink('https://app.openathlete.org/', attribution)).toBeNull();
  });
});
