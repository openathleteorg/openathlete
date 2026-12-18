import { emailLanguageSchema } from '@openathlete/shared';

import { buildCoachStartEmail } from './coach-start.template';

const props = {
  language: 'EN' as const,
  name: 'Lea',
  signature: 'Tristan',
  footer: { kind: 'account' as const },
  options: { computer: false, help: false, team: false },
  tool: null,
  inviteUrl: 'https://app.example/dashboard/coach?open=invite',
  importUrl: 'https://app.example/dashboard/migration?from=coach_email',
  helpUrl: 'https://app.example/dashboard/coach?open=help',
  appUrl: 'https://app.example',
};

describe('the coach start email', () => {
  it.each(emailLanguageSchema.options)('renders in %s', (language) => {
    const { subject, html, text } = buildCoachStartEmail({
      ...props,
      language,
      options: { computer: true, help: true, team: true },
      tool: 'TRAININGPEAKS',
    });
    expect(subject).toBeTruthy();
    expect(html).toContain(props.inviteUrl);
    expect(html).toContain(props.importUrl);
    expect(text).toContain(props.helpUrl);
    expect(text).toContain('app.example');
    expect(text).toContain('TrainingPeaks');
  });

  it('gives two ways and no help where the instance has no team', () => {
    const { text } = buildCoachStartEmail(props);
    expect(text).toContain('Invite my athletes');
    expect(text).toContain('Open the import');
    expect(text).not.toContain(props.helpUrl);
    expect(text).toContain('they pay nothing, keep their history');
    expect(text).not.toContain('computer');
  });

  it('suggests a computer to a coach who signed up on a phone', () => {
    const { text } = buildCoachStartEmail({
      ...props,
      language: 'FR',
      options: { computer: true, help: false, team: false },
    });
    expect(text).toContain(
      'Planifier pour vos athlètes est plus confortable sur ordinateur : retrouvez votre espace sur app.example.',
    );
  });

  it('names what each tool brings, without promising an import that does not exist', () => {
    const team = { computer: false, help: true, team: true };
    const fromTool = (tool: 'TRAININGPEAKS' | 'NOLIO' | 'OTHER') =>
      buildCoachStartEmail({ ...props, language: 'FR', options: team, tool })
        .text;
    expect(fromTool('TRAININGPEAKS')).toContain(
      'Vous venez de TrainingPeaks : vos plans et votre bibliothèque s’importent, et on peut le faire avec vous.',
    );
    expect(fromTool('NOLIO')).toContain(
      'Vous venez de Nolio : les séances que vous en exportez en fichiers',
    );
    expect(fromTool('NOLIO')).not.toContain('vos plans et votre bibliothèque');
    expect(fromTool('OTHER')).toContain('on peut faire la migration avec vous');
  });
});
