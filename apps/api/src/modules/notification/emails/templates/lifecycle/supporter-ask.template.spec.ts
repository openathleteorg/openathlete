import { SUPPORTER_GAUGE_FROM } from '@openathlete/shared';

import { buildSupporterAskEmail } from './supporter-ask.template';

const props = {
  language: 'EN' as const,
  name: 'Ana',
  signature: 'Tristan',
  footer: { kind: 'account' as const },
  weeks: 6,
  activityCount: 40,
  subscriptionUrl: 'https://app.example/dashboard/settings?tab=subscription',
};

describe('the one-time ask email', () => {
  it('says what the Supporters cover while they are few, not how few they are', () => {
    const { text } = buildSupporterAskEmail({
      ...props,
      supporters: 11,
      coveragePercent: 34,
    });

    expect(text).toContain('Today they cover 34% of the costs.');
    expect(text).not.toContain('11 of them');
    expect(text).not.toContain('The goal');
  });

  it('counts them against the goal once they are a crowd', () => {
    const { text } = buildSupporterAskEmail({
      ...props,
      supporters: SUPPORTER_GAUGE_FROM,
      coveragePercent: 34,
    });

    expect(text).toContain(`There are ${SUPPORTER_GAUGE_FROM} of them today.`);
    expect(text).not.toContain('Today they cover');
  });

  it('gives no figure when the costs are not known', () => {
    const { text } = buildSupporterAskEmail({
      ...props,
      supporters: 3,
      coveragePercent: null,
    });

    expect(text).not.toContain('of them');
    expect(text).not.toContain('cover');
    expect(text).toContain('The details are here');
  });
});
