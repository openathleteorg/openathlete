import { SPORT_TYPE } from '@openathlete/shared';

import { buildCoachSearchRequestEmail } from './coach-search-request.template';

const request = {
  email: 'runner@example.com',
  firstName: 'Lea',
  sport: SPORT_TYPE.TRAIL_RUNNING,
  goal: 'My first <ultra>',
  coachLanguage: 'pt',
  format: 'EITHER',
  city: 'Lyon',
  budget: 'FROM_50_TO_100',
} as const;

// Intl separates amounts with narrow and thin spaces
const plain = (text: string) => text.replace(/\s/g, ' ');

describe('coach search request email', () => {
  it('reads as words in the team’s language, never as codes', () => {
    const text = plain(
      buildCoachSearchRequestEmail({ ...request, language: 'EN' }).text,
    );

    expect(text).toContain('Lea is looking for a coach');
    expect(text).toContain('Email: runner@example.com');
    expect(text).toContain('Sport: Trail');
    expect(text).toContain('Coach’s language: Portuguese');
    expect(text).toContain('Format: Remote or in person');
    expect(text).toContain('City: Lyon');
    expect(text).toContain('Budget: €50–€100 / month');
    expect(text).toContain('Reply to this email to write to Lea.');
    for (const code of ['TRAIL_RUNNING', 'EITHER', 'FROM_50_TO_100']) {
      expect(text).not.toContain(code);
    }
  });

  it('writes French to a French-speaking team, and escapes the goal', () => {
    const { text, html } = buildCoachSearchRequestEmail({
      ...request,
      budget: 'OVER_200',
      language: 'FR',
    });

    expect(plain(text)).toContain('Langue du coach: Portugais');
    expect(plain(text)).toContain('Budget: Plus de 200 € / mois');
    expect(html).toContain('My first &lt;ultra&gt;');
  });
});
