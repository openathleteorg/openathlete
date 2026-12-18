import { emailLanguageSchema } from '@openathlete/shared';

import { buildCoachQuestionEmail } from './coach-question.template';

const props = {
  language: 'EN' as const,
  name: 'Lea',
  signature: 'Tristan',
  footer: { kind: 'account' as const },
  help: true,
  helpUrl: 'https://app.example/dashboard/coach?open=help',
};

describe('the coach question email', () => {
  it.each(emailLanguageSchema.options)('renders in %s', (language) => {
    const { subject, text } = buildCoachQuestionEmail({ ...props, language });
    expect(subject).toMatch(/\?$/);
    expect(text).toContain(props.helpUrl);
    expect(text).toContain('Tristan');
  });

  it('does not offer the help again to a coach who asked for it', () => {
    const { text } = buildCoachQuestionEmail({ ...props, help: false });
    expect(text).toContain('Just reply to this email');
    expect(text).not.toContain(props.helpUrl);
  });
});
