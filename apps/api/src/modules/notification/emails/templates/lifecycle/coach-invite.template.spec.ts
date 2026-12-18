import { emailLanguageSchema } from '@openathlete/shared';

import { buildCoachInviteEmail } from './coach-invite.template';

const props = {
  language: 'EN' as const,
  signature: 'The OpenAthlete team',
  footer: { kind: 'account' as const },
  help: false,
  inviteUrl: 'https://app.example/dashboard/coach?open=invite',
  helpUrl: 'https://app.example/dashboard/coach?open=help',
};

describe('the coach invite email', () => {
  it.each(emailLanguageSchema.options)('renders in %s', (language) => {
    const { subject, html, text } = buildCoachInviteEmail({
      ...props,
      language,
      help: true,
    });
    expect(subject).toContain('5');
    expect(html).toContain(props.inviteUrl);
    expect(text).toContain(props.helpUrl);
    // The watches that receive planned sessions, and no other
    expect(text).toContain('Garmin');
    expect(text).toContain('COROS');
    expect(text).toContain('Suunto');
    expect(text).not.toMatch(/Polar|Apple Watch|Wahoo/);
  });

  it('offers no help where the instance has no team', () => {
    const { text } = buildCoachInviteEmail(props);
    expect(text).not.toContain(props.helpUrl);
    expect(text).toContain('The OpenAthlete team');
  });
});
