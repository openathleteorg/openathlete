import { emailLanguageSchema } from '@openathlete/shared';

import { buildAiAccessRequestEmail } from './ai-access-request.template';

describe("a coach's request to allow their AI assistant", () => {
  it.each(emailLanguageSchema.options)(
    'names the coach in %s and links to the settings',
    (language) => {
      const url = 'https://app.example/dashboard/settings?tab=coaches';
      const { html, text } = buildAiAccessRequestEmail({
        coachName: 'Ana Lopez',
        url,
        language,
      });
      expect(text).toContain('Ana Lopez');
      expect(text).toContain('ChatGPT');
      expect(html).toContain(url);
    },
  );
});
