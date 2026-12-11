import { emailLanguageSchema } from '@openathlete/shared';

import { buildCoachInvitationExistingEmail } from './coach-invitation-existing.template';

const props = {
  athleteName: 'Ana Lopez',
  url: 'https://app.example/dashboard/settings?tab=invitations',
};

describe('the invitation to coach someone, for an existing coach', () => {
  it.each(emailLanguageSchema.options)(
    'says in %s that this athlete costs nothing within the limit',
    (language) => {
      const { html, text } = buildCoachInvitationExistingEmail({
        ...props,
        language,
        freeAthletes: 5,
      });
      expect(text).toContain('Ana Lopez');
      expect(text).toContain('5');
      expect(html).toContain(props.url);
    },
  );

  it.each(emailLanguageSchema.options)(
    'says nothing about paying in %s without billing',
    (language) => {
      const bare = buildCoachInvitationExistingEmail({ ...props, language });
      const billed = buildCoachInvitationExistingEmail({
        ...props,
        language,
        freeAthletes: 5,
      });
      expect(bare.text).not.toContain(' 5 ');
      expect(billed.text.length).toBeGreaterThan(bare.text.length);
    },
  );
});
