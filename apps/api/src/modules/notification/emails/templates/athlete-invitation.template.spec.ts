import { emailLanguageSchema } from '@openathlete/shared';

import { buildAthleteInvitationEmail } from './athlete-invitation.template';

describe('the invitation a coach sends to someone without an account', () => {
  it.each(emailLanguageSchema.options)(
    'names the coach in %s, in the subject as in the text, with the link',
    (language) => {
      const url = 'https://app.example/auth/create-account?invitation=abc';
      const { subject, html, text } = buildAthleteInvitationEmail({
        coachName: 'Ana Lopez',
        url,
        language,
      });
      expect(subject).toContain('Ana Lopez');
      expect(text.startsWith(subject)).toBe(true);
      expect(html).toContain(url);
      // The three promises of the coach's link page, and the two notes
      expect(text.split('\n\n').length).toBeGreaterThanOrEqual(8);
    },
  );

  it('tells an athlete in French that they pay nothing', () => {
    const { text } = buildAthleteInvitationEmail({
      coachName: 'Ana Lopez',
      url: 'https://app.example/i',
      language: 'FR',
    });
    expect(text).toContain('Gratuit pour vous');
    expect(text).toContain('sur votre montre');
  });
});
