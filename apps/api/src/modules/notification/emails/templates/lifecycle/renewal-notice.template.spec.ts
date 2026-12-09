import { emailLanguageSchema } from '@openathlete/shared';

import { buildRenewalNoticeEmail } from './renewal-notice.template';

const props = {
  name: 'Ana',
  signature: 'Tristan',
  footer: { kind: 'account' } as const,
  plan: 'Organisation',
  renewsOn: new Date('2028-03-28T09:00:00Z'),
  price: '290 €',
  cancelUrl: 'https://app.example/dashboard/settings?tab=clubs&cancel=1',
  club: true,
};

describe('renewal notice email', () => {
  it('announces a new 12-month commitment of a monthly Organisation, before VAT', () => {
    const email = buildRenewalNoticeEmail({
      ...props,
      language: 'EN',
      organisation: { clubName: 'Lakeside', athletes: 1000, monthly: true },
    });
    expect(email.text).toContain(
      'Your Organisation (Lakeside, up to 1,000 athletes) subscription to OpenAthlete reaches the end of its 12-month commitment on 28 March 2028. It then renews for another 12-month commitment, at 290 € excl. VAT a month.',
    );
    expect(email.text).toContain('290 € excl. VAT a month for 12 months');
    expect(email.text).toContain('end of the current commitment');
    expect(email.text).not.toContain('for one year');
  });

  it('is written in every language, for a yearly one too', () => {
    for (const language of emailLanguageSchema.options) {
      for (const monthly of [true, false]) {
        const email = buildRenewalNoticeEmail({
          ...props,
          language,
          organisation: { clubName: 'Lakeside', athletes: 300, monthly },
        });
        expect(email.text).toContain('Lakeside');
        expect(email.text).toContain('300');
        expect(email.text).not.toContain('undefined');
      }
    }
  });
});
