import { EmailLanguage } from '@openathlete/shared';

import { buildRecordEmail, recordPush } from './record.template';

const LANGUAGES: EmailLanguage[] = [
  'FR',
  'EN',
  'IT',
  'ES',
  'PT_BR',
  'DE',
  'PL',
  'NL',
];

const run = {
  family: 'RUN' as const,
  type: 'SPEED' as const,
  distance: 5000,
  duration: null,
  value: 1450,
  previous: 1471,
};

const email = (language: EmailLanguage, record = run) =>
  buildRecordEmail({
    language,
    name: 'Ana',
    signature: 'Tristan',
    footer: {
      kind: 'list',
      reason: 'the monthly recap’s reason',
      unsubscribeUrl: 'https://app.example/emails/unsubscribe?token=t',
      preferencesUrl: 'https://app.example/dashboard/settings?tab=profile',
    },
    record: { ...record, url: 'https://app.example/dashboard/activity/7' },
    recordsUrl: 'https://app.example/dashboard/records',
  });

describe('record email', () => {
  it('names the record, its value and the one it beat, with the session', () => {
    const { subject, text } = email('EN');
    expect(subject).toBe('New record: 5 km – 24:10');
    expect(text).toContain('Running · 5 km – 24:10');
    expect(text).toContain('Your previous record: 24:31.');
    expect(text).toContain('https://app.example/dashboard/activity/7');
    expect(text).toContain('https://app.example/dashboard/records');
  });

  it('tells a power record in watts over its duration', () => {
    const { subject, text } = email('FR', {
      family: 'RIDE' as const,
      type: 'POWER' as const,
      distance: null,
      duration: 1200,
      value: 262.4,
      previous: 255,
    } as never);
    expect(subject).toBe('Record battu : Puissance sur 20 min – 262 W');
    expect(text).toContain('Ton record précédent : 255 W.');
  });

  it('says why it came in its own words, and how to stop it', () => {
    const { text } = email('EN');
    expect(text).toContain('once a week at most');
    expect(text).not.toContain('monthly recap’s reason');
    expect(text).toContain('https://app.example/emails/unsubscribe?token=t');
  });

  it.each(LANGUAGES)('sells nothing and reads whole in %s', (language) => {
    const { subject, text, html } = email(language);
    expect(subject).toContain('24:10');
    expect(text).toContain('24:31');
    expect(`${text}${html}`).not.toMatch(/undefined|Supporter|Coach Pro|€/);
  });

  it('gives the push the same words: the record, then the old one', () => {
    expect(recordPush('FR', { ...run, url: null })).toEqual({
      title: 'Record battu : 5 km – 24:10',
      body: 'Course à pied. Ton record précédent : 24:31.',
    });
  });
});
