import { emailLanguageSchema } from '@openathlete/shared';

import { buildSupportLetterEmail } from './support-letter.template';

const props = {
  name: 'Ana',
  signature: 'Tristan',
  footer: { kind: 'account' as const },
  activityCount: 1234,
  coveragePercent: 34,
  nextYear: 2027,
  yearPrice: '50 €',
  oncePrice: '50 €',
  subscriptionUrl: 'https://app.example/dashboard/settings?tab=subscription',
  freeAthletes: 5,
  coachTrialDays: 30,
  coachesUrl: 'https://openathlete.org/fr/coaches',
};

describe('the letter of the support campaign', () => {
  it('reads as the reference text in French', () => {
    const email = buildSupportLetterEmail({ ...props, language: 'FR' });

    expect(email.subject).toBe(
      'Pourquoi OpenAthlete ne vous montrera jamais de pub',
    );
    expect(email.text).toContain('Bonjour Ana,');
    // Whatever space the locale puts in a number or before a percent sign
    expect(email.text).toMatch(
      /Cette année, OpenAthlete a synchronisé 1\s234 de vos activités\. Les serveurs, la synchro Garmin, COROS et Suunto, et le temps que j'y passe sont financés par une poignée de Supporters\. Ils couvrent aujourd'hui 34\s% des frais\./,
    );
    expect(email.text).toMatch(
      /aidez-le à rester libre en 2027\. 50 € pour l'année, ou 50 € une seule fois, sans abonnement\./,
    );
    expect(email.text).toContain('Je soutiens OpenAthlete pour 2027');
    expect(email.text).toContain(props.subscriptionUrl);
    expect(email.text).toContain("Merci d'être là,");
    expect(email.text).toContain('Tristan');
  });

  it('ends with the Coach offer and where to follow the project', () => {
    const { html, text } = buildSupportLetterEmail({
      ...props,
      language: 'FR',
    });

    expect(text).toContain(
      "Le coaching est gratuit jusqu'à 5 athlètes, et le plan Coach commence par 30 jours sans prélèvement.",
    );
    expect(html).toContain('href="https://openathlete.org/fr/coaches"');
    expect(html).toContain('href="https://www.youtube.com/@openathlete"');
    expect(html).toContain('href="https://www.instagram.com/openathleteorg/"');
    // After the ask: the letter keeps one button, for the Supporter offer
    expect(text.indexOf('Instagram')).toBeGreaterThan(
      text.indexOf("Merci d'être là"),
    );
  });

  it('leaves out what it does not know', () => {
    const { text } = buildSupportLetterEmail({
      ...props,
      language: 'EN',
      activityCount: 0,
      coveragePercent: null,
      oncePrice: null,
    });

    expect(text).not.toContain('synced');
    expect(text).not.toContain('cover');
    expect(text).toContain('50 € for the year.');
    expect(text).not.toContain('just once');
  });

  it.each(emailLanguageSchema.options)(
    'is whole in %s: every figure placed, no placeholder left',
    (language) => {
      const email = buildSupportLetterEmail({ ...props, language });

      expect(email.text).toContain('2027');
      expect(email.text).toContain('34');
      expect(email.text).toContain('50 €');
      expect(email.text).toContain('30');
      expect(email.text).toContain('YouTube');
      expect(`${email.subject}${email.text}`).not.toMatch(/[{}]|undefined/);
    },
  );
});
