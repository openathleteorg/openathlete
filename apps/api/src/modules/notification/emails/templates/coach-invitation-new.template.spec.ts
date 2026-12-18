import { emailLanguageSchema } from '@openathlete/shared';

import { buildCoachInvitationNewEmail } from './coach-invitation-new.template';

const props = {
  athleteName: 'Ana Lopez',
  url: 'https://app.example/auth/create-account?coach-invitation=abc',
};
const pricing = { freeAthletes: 5, monthFromCents: 1200 };

describe('the invitation to coach someone, for a new coach', () => {
  describe.each(emailLanguageSchema.options)('in %s', (language) => {
    it('answers what it costs, for whom, and how to move', () => {
      const { html, text } = buildCoachInvitationNewEmail({
        ...props,
        language,
        pricing,
        migrationHelp: true,
        hosted: true,
      });
      expect(text).toContain('Ana Lopez');
      expect(html).toContain(props.url);
      expect(text).toContain('5');
      expect(text).toMatch(/12/);
      expect(text).toContain('TrainingPeaks');
      expect(text).toContain('Nolio');
      expect(text).toContain('openathlete.org');
      expect(text).toContain('/coaches');
      // The watches that receive planned sessions, and no other
      expect(text).toMatch(/Garmin.*COROS.*Suunto/);
      expect(text).not.toMatch(/Polar|Apple Watch|Wahoo/);
      expect(text).toContain('7');
    });

    it('names no price, no help and no website on a bare instance', () => {
      const { text } = buildCoachInvitationNewEmail({ ...props, language });
      expect(text).not.toMatch(/€|EUR|12/);
      const helped = buildCoachInvitationNewEmail({
        ...props,
        language,
        migrationHelp: true,
      }).text;
      expect(helped.length).toBeGreaterThan(text.length);
      expect(text).not.toContain('openathlete.org');
      expect(text).toContain('TrainingPeaks');
    });
  });

  it('links to the website in the email’s language', () => {
    const link = (language: 'EN' | 'FR' | 'PT_BR') =>
      buildCoachInvitationNewEmail({ ...props, language, hosted: true }).text;
    expect(link('EN')).toContain('https://openathlete.org/coaches');
    expect(link('FR')).toContain('https://openathlete.org/fr/coaches');
    expect(link('PT_BR')).toContain('https://openathlete.org/pt-br/coaches');
  });
});
