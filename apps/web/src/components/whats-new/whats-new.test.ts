import { describe, expect, it, vi } from 'vitest';

import { FEATURES, Feature, FeatureAccessDto } from '@openathlete/shared';

import { WHATS_NEW, type WhatsNewEntry } from './entries';
import { isPerkEntry, unreadIds, visibleEntries } from './whats-new';

vi.mock('@/api/subscription', () => ({ useCurrentSubscription: vi.fn() }));
vi.mock('@/contexts/auth', () => ({ useUserRoles: vi.fn() }));
vi.mock('@/utils/capacitor', () => ({ purchaseChannel: vi.fn() }));

const entry = (over: Partial<WhatsNewEntry>): WhatsNewEntry => ({
  id: 'one',
  date: '2026-12-10',
  title: () => 'title',
  body: () => 'body',
  image: 'one.webp',
  ...over,
});

const access = (
  reason: FeatureAccessDto['reason'],
  available: boolean,
): FeatureAccessDto => ({
  available,
  reason,
  availableToAllOn: reason === 'early-access' ? '2027-01-13' : null,
});

describe('WHATS_NEW', () => {
  it('has unique ids, newest first, with texts and an image', () => {
    const ids = WHATS_NEW.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(WHATS_NEW.map((item) => item.date)).toEqual(
      WHATS_NEW.map((item) => item.date)
        .sort()
        .reverse(),
    );
    for (const item of WHATS_NEW) {
      expect(item.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(item.title()).not.toBe('');
      expect(item.body()).not.toBe('');
      expect(item.image).not.toBe('');
      if (item.feature) expect(FEATURES[item.feature]).toBeDefined();
    }
  });
});

describe('visibleEntries', () => {
  const world = entry({ feature: Feature.WORLD });

  it('keeps coach entries for coaches', () => {
    const coach = entry({ audience: 'coach' });
    const context = { features: undefined, channel: 'stripe' as const };
    expect(visibleEntries([coach], { ...context, roles: ['ATHLETE'] })).toEqual(
      [],
    );
    expect(
      visibleEntries([coach], { ...context, roles: ['ATHLETE', 'COACH'] }),
    ).toHaveLength(1);
  });

  it('says nothing of plans where nothing is sold', () => {
    const [item] = visibleEntries([world], {
      roles: ['ATHLETE'],
      features: { [Feature.WORLD]: access('free', true) },
      channel: 'stripe',
    });
    expect(isPerkEntry(item)).toBe(false);
  });

  it('tells what a Supporter has first and what the others miss', () => {
    const context = { roles: ['ATHLETE' as const], channel: 'stripe' as const };
    const [has] = visibleEntries([world], {
      ...context,
      features: { [Feature.WORLD]: access('early-access', true) },
    });
    const [misses] = visibleEntries([world], {
      ...context,
      features: { [Feature.WORLD]: access('early-access', false) },
    });
    expect(isPerkEntry(has) && has.state?.available).toBe(true);
    expect(isPerkEntry(misses) && misses.state?.locked).toBe(true);
  });

  it('leaves out what a build cannot sell', () => {
    expect(
      visibleEntries([world, entry({ id: 'two' })], {
        roles: ['ATHLETE'],
        features: { [Feature.WORLD]: access('early-access', false) },
        channel: null,
      }).map((item) => item.id),
    ).toEqual(['two']);
  });
});

describe('unreadIds', () => {
  const now = new Date('2026-12-14T12:00:00Z');

  it('holds what was not read, without the old entries', () => {
    const entries = [
      entry({ id: 'new' }),
      entry({ id: 'read' }),
      entry({ id: 'old', date: '2026-09-01' }),
    ];
    expect([...unreadIds(entries, ['read'], now)]).toEqual(['new']);
  });
});
