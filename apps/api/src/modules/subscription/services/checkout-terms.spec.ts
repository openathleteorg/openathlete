import { emailLanguageSchema } from '@openathlete/shared';

import {
  CHECKOUT_TERMS_MAX_LENGTH,
  checkoutTermsMessage,
  termsOfSaleUrl,
} from './checkout-terms';

describe('checkoutTermsMessage', () => {
  it.each(emailLanguageSchema.options)(
    'links the terms of sale of the %s website, within what Stripe accepts',
    (language) => {
      // A subscription, then a one-time payment
      for (const message of [
        checkoutTermsMessage(language),
        checkoutTermsMessage(language, true),
      ]) {
        expect(message).toContain(`](${termsOfSaleUrl(language)})`);
        expect(message).toMatch(/\[[^\]]+\]\(https:\/\/openathlete\.org\//);
        // The right of withdrawal and its refund are part of what is ticked
        expect(message).toContain('14');
        expect(message.length).toBeLessThanOrEqual(CHECKOUT_TERMS_MAX_LENGTH);
      }
    },
  );

  it('does not speak of a subscription for a one-time payment', () => {
    expect(checkoutTermsMessage('EN', true)).not.toContain('subscription');
    expect(checkoutTermsMessage('FR', true)).not.toContain('abonnement');
    expect(checkoutTermsMessage('EN')).toContain('subscription');
  });

  it('opens the terms in the language of the account', () => {
    expect(termsOfSaleUrl('FR')).toBe(
      'https://openathlete.org/fr/terms-of-sale',
    );
    expect(termsOfSaleUrl('PT_BR')).toBe(
      'https://openathlete.org/pt-br/terms-of-sale',
    );
    // English has no prefix on the website
    expect(termsOfSaleUrl('EN')).toBe('https://openathlete.org/terms-of-sale');
  });
});
