import { emailLanguageSchema } from '@openathlete/shared';

import { buildWelcomeEmail } from './welcome.template';

const connections_url = 'https://app.example/dashboard/settings?tab=connectors';
const invite_url = 'https://app.example/dashboard/coach?open=invite';

describe('the welcome email', () => {
  it.each(emailLanguageSchema.options)(
    'sends an athlete to their watch in %s',
    (language) => {
      const { html } = buildWelcomeEmail({ connections_url, language });
      expect(html).toContain('tab=connectors');
      expect(html).not.toContain('open=invite');
    },
  );

  it.each(emailLanguageSchema.options)(
    'sends a coach who does not train to their invitations in %s',
    (language) => {
      const athlete = buildWelcomeEmail({ connections_url, language });
      const coach = buildWelcomeEmail({
        connections_url,
        invite_url,
        signature: 'Tristan',
        language,
      });
      expect(coach.html).toContain('open=invite');
      // Nothing about a watch the coach does not wear
      expect(coach.html).not.toContain('tab=connectors');
      expect(coach.text).not.toContain('Strava');
      expect(coach.text).not.toBe(athlete.text);
      expect(coach.text).toContain('Tristan');
    },
  );
});
