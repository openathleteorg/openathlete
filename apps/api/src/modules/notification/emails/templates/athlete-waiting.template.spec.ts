import { emailLanguageSchema } from '@openathlete/shared';

import { buildAthleteWaitingEmail } from './athlete-waiting.template';

const props = {
  athleteName: 'Ana Lopez',
  url: 'https://app.example/dashboard/settings?tab=subscription',
};
const coach = {
  freeAthletes: 5,
  coachAthletes: 15,
  monthCents: 1200,
  yearCents: 12000,
  freeDays: 30,
};

describe('the word to a coach whose athlete waits for room', () => {
  it.each(emailLanguageSchema.options)(
    'says in %s who waits, the price and the days without a charge',
    (language) => {
      const { html, text } = buildAthleteWaitingEmail({
        ...props,
        coach,
        language,
      });
      expect(text).toContain('Ana Lopez');
      expect(text).toContain('15');
      expect(text).toContain('120');
      expect(text).toContain('30');
      expect(html).toContain(props.url);
    },
  );

  it.each(emailLanguageSchema.options)(
    'promises no free days in %s to someone who had them',
    (language) => {
      const { text } = buildAthleteWaitingEmail({
        ...props,
        coach: { ...coach, freeDays: null },
        language,
      });
      expect(text).toContain('120');
      expect(text).not.toContain('30');
    },
  );

  it.each(emailLanguageSchema.options)(
    'names no price in %s to a coach whose paid plan is full',
    (language) => {
      const { text } = buildAthleteWaitingEmail({
        ...props,
        coach: null,
        language,
      });
      expect(text).toContain('Ana Lopez');
      expect(text).not.toContain('120');
    },
  );
});
