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
      const message = checkoutTermsMessage(language);
      expect(message).toContain(`](${termsOfSaleUrl(language)})`);
      expect(message).toMatch(/\[[^\]]+\]\(https:\/\/openathlete\.org\//);
      // The right of withdrawal and its refund are part of what is ticked
      expect(message).toContain('14');
      expect(message.length).toBeLessThanOrEqual(CHECKOUT_TERMS_MAX_LENGTH);
    },
  );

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
