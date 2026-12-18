import { buildMigrationHelpRequestEmail } from './migration-help-request.template';

const request = {
  email: 'coach@example.com',
  firstName: 'Lea',
  tool: 'TRAININGPEAKS',
  athleteCount: 24,
  hasExport: true,
} as const;

describe('migration help request email', () => {
  it('names the tool and the team, never codes', () => {
    const { text } = buildMigrationHelpRequestEmail({
      ...request,
      language: 'EN',
    });

    expect(text).toContain('Lea wants to move their team');
    expect(text).toContain('Email: coach@example.com');
    expect(text).toContain('Current tool: TrainingPeaks');
    expect(text).toContain('Athletes: 24');
    expect(text).toContain('Export available: Yes');
    expect(text).not.toContain('TRAININGPEAKS');
  });

  it('translates the tools without a brand', () => {
    const { text } = buildMigrationHelpRequestEmail({
      ...request,
      tool: 'SPREADSHEET',
      hasExport: false,
      language: 'FR',
    });

    expect(text).toContain('Outil actuel: Tableur ou messagerie');
    expect(text).toContain('Export disponible: Non');
  });
});
