import { emailLanguageSchema } from '@openathlete/shared';

import { buildMigrationReviewTeamEmail } from './migration-review-team.template';
import { buildMigrationReviewEmail } from './migration-review.template';

describe('migration review emails', () => {
  it('names the platform when there is one, and reads well without', () => {
    const named = buildMigrationReviewEmail({
      stage: 'received',
      source: 'Garmin Connect',
      url: 'https://app.example.org/dashboard/migration?import=7',
      language: 'FR',
    });
    expect(named.text).toContain('votre export Garmin Connect');
    expect(named.text).toContain('48 heures ouvrées');
    expect(named.text).toContain('/dashboard/migration?import=7');

    for (const language of emailLanguageSchema.options) {
      for (const stage of [
        'received',
        'assisted',
        'ready',
        'waiting',
      ] as const) {
        const { text } = buildMigrationReviewEmail({
          stage,
          source: null,
          url: 'https://app.example.org',
          language,
        });
        expect(text).not.toMatch(/\bnull\b|undefined|\S {2}\S/);
      }
    }
  });

  it('gives the team what it needs, and only what the user said', () => {
    const { text } = buildMigrationReviewTeamEmail({
      reason: 'assisted',
      migrationImportId: 7,
      firstName: 'Ana',
      email: 'coach@example.org',
      source: 'TrainingPeaks',
      files: '3 × 120 MB',
      target: 'athlete',
      unreadableCount: 0,
      error: null,
      note: 'Mes 25 athlètes',
      language: 'FR',
    });
    expect(text).toContain('Un utilisateur nous confie son import (#7)');
    expect(text).toContain('E-mail: coach@example.org');
    expect(text).toContain('Destination: Le calendrier d’un athlète');
    expect(text).toContain('Son message: Mes 25 athlètes');
    expect(text).not.toMatch(/Fichiers non lus|Erreur/);
  });
});
