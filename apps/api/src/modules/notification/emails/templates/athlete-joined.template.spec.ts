import { emailLanguageSchema } from '@openathlete/shared';

import { buildAthleteJoinedEmail } from './athlete-joined.template';

describe('the word to a coach whose athlete joined', () => {
  it.each(emailLanguageSchema.options)(
    'says in %s who joined and links to their calendar',
    (language) => {
      const url = 'https://app.example/dashboard/calendar/12';
      const { html, text } = buildAthleteJoinedEmail({
        athleteName: 'Ana Lopez',
        url,
        language,
      });
      expect(text).toContain('Ana Lopez');
      expect(html).toContain(url);
    },
  );
});
