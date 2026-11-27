import {
  TERMS_OF_SALE_VERSION,
  emailLanguageSchema,
} from '@openathlete/shared';

import {
  TERMS_CHANGES_VERSION,
  buildTermsUpdatedEmail,
} from './terms-updated.template';

const props = {
  name: 'Ana',
  signature: 'Tristan',
  footer: { kind: 'account' } as const,
  since: new Date(`${TERMS_OF_SALE_VERSION}T00:00:00Z`),
  termsUrl: 'https://openathlete.org/fr/terms-of-sale',
  subscriptionUrl: 'https://app.example/dashboard/settings?tab=subscription',
};

describe('terms updated email', () => {
  // The email says in one sentence what the version changes: a new version
  // of the terms needs that sentence rewritten, in every language
  it('describes the version of the terms in force', () => {
    expect(TERMS_CHANGES_VERSION).toBe(TERMS_OF_SALE_VERSION);
  });

  it('says what changes, from when, and how to leave', () => {
    const email = buildTermsUpdatedEmail({ ...props, language: 'FR' });
    expect(email.subject).toBe(
      'les conditions de vente de votre abonnement changent',
    );
    expect(email.text).toContain('Bonjour Ana,');
    expect(email.text).toContain('depuis le 30 novembre');
    expect(email.text).toContain('au plus tôt 30 jours après ce message');
    expect(email.text).toContain('résilier à tout moment');
    expect(email.text).toContain(props.termsUrl);
    expect(email.text).toContain(props.subscriptionUrl);
  });

  it('says everything one release changes, and the consent on the payment page when it is on', () => {
    const plain = buildTermsUpdatedEmail({ ...props, language: 'FR' }).text;
    for (const part of [
      'Coach et Coach Pro',
      'plan Club',
      'paiement unique',
      'Android',
      'vous gardez tout',
    ]) {
      expect(plain).toContain(part);
    }
    expect(plain).not.toContain('page de paiement');
    expect(
      buildTermsUpdatedEmail({
        ...props,
        language: 'FR',
        termsAtCheckout: true,
      }).text,
    ).toContain('directement sur la page de paiement');
  });

  it.each(emailLanguageSchema.options)('is written in %s', (language) => {
    const email = buildTermsUpdatedEmail({ ...props, language });
    expect(email.subject.length).toBeGreaterThan(10);
    expect(email.html).toContain(props.termsUrl);
    // No sentence left in French in another language
    if (language !== 'FR') expect(email.text).not.toContain('Bonjour');
  });
});
