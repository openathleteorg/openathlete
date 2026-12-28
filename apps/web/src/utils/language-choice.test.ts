// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { alignLanguage, rememberLanguageChoice } from './language-choice';
import { localeChosen, noteLocaleOrigin } from './locale-cookie';

const api = vi.hoisted(() => ({ updateLanguage: vi.fn() }));
const paraglide = vi.hoisted(() => ({
  locale: 'en',
  setLocale: vi.fn(),
  reload: vi.fn(),
}));

vi.mock('@/api/user/user.api', () => ({
  UserAPI: { updateLanguage: api.updateLanguage },
}));
vi.mock('@/paraglide/runtime', () => ({
  getLocale: () => paraglide.locale,
  setLocale: paraglide.setLocale,
  isLocale: (value: unknown) =>
    [
      'en',
      'fr',
      'it',
      'es',
      'pt-BR',
      'de',
      'pl',
      'nl',
      'ja',
      'zh-Hant',
      'zh-Hans',
    ].includes(value as string),
}));

/** A device that already had this language before the app started */
const chosenHere = (locale: string) => {
  paraglide.locale = locale;
  noteLocaleOrigin({ cookie: `OA_LOCALE=${locale}` });
};

/** A device that had none: the app shows its default */
const nothingChosen = () => {
  paraglide.locale = 'en';
  noteLocaleOrigin({ cookie: '' });
};

describe('alignLanguage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localeChosen();
    paraglide.locale = 'en';
    paraglide.setLocale.mockImplementation((locale: string) => {
      paraglide.locale = locale;
    });
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { search: '', reload: paraglide.reload },
    });
  });

  it('gives the account the language the app is shown in', async () => {
    // The app in French, the account in English: Stripe and emails followed
    // the account
    chosenHere('fr');
    await alignLanguage('EN', '');
    expect(api.updateLanguage).toHaveBeenCalledWith('FR');
    expect(paraglide.setLocale).not.toHaveBeenCalled();
  });

  it('changes nothing when both already agree', async () => {
    chosenHere('de');
    await alignLanguage('DE', '');
    expect(api.updateLanguage).not.toHaveBeenCalled();
    expect(paraglide.reload).not.toHaveBeenCalled();
  });

  it("shows the account's language on a device where nobody chose one", async () => {
    nothingChosen();
    await alignLanguage('ES', '');
    // The default locale (en) is no choice: the account keeps Spanish
    expect(api.updateLanguage).not.toHaveBeenCalled();
    expect(paraglide.setLocale).toHaveBeenCalledWith('es', { reload: false });
    expect(paraglide.reload).toHaveBeenCalledOnce();

    // The next start finds the language kept, and agrees with the account
    vi.clearAllMocks();
    noteLocaleOrigin({ cookie: 'OA_LOCALE=es' });
    await alignLanguage('ES', '');
    expect(api.updateLanguage).not.toHaveBeenCalled();
    expect(paraglide.reload).not.toHaveBeenCalled();
  });

  it('stays a default on the next start until something is chosen', async () => {
    // Paraglide wrote its default back: the cookie is no choice
    nothingChosen();
    noteLocaleOrigin({ cookie: 'OA_LOCALE=en' });
    await alignLanguage('FR', '');
    expect(api.updateLanguage).not.toHaveBeenCalled();
    expect(paraglide.setLocale).toHaveBeenCalledWith('fr', { reload: false });
  });

  it('does not reload forever when the language cannot be kept', async () => {
    nothingChosen();
    paraglide.setLocale.mockImplementation(() => {});
    await alignLanguage('FR', '');
    expect(paraglide.reload).not.toHaveBeenCalled();
  });

  it('saves a language picked before signing in, once', async () => {
    nothingChosen();
    rememberLanguageChoice('it');
    paraglide.locale = 'it';
    await alignLanguage('FR', '');
    expect(api.updateLanguage).toHaveBeenCalledWith('IT');
    expect(paraglide.setLocale).not.toHaveBeenCalled();

    api.updateLanguage.mockClear();
    await alignLanguage('IT', '');
    expect(api.updateLanguage).not.toHaveBeenCalled();
  });

  it('maps Brazilian Portuguese, Polish and Dutch to the API codes', async () => {
    await alignLanguage('EN', '?lang=pt-BR');
    expect(api.updateLanguage).toHaveBeenCalledWith('PT_BR');
    await alignLanguage('EN', '?lang=pl');
    expect(api.updateLanguage).toHaveBeenCalledWith('PL');
    await alignLanguage('EN', '?lang=nl');
    expect(api.updateLanguage).toHaveBeenCalledWith('NL');
  });

  it('sends Japanese users the English emails', async () => {
    await alignLanguage('FR', '?lang=ja');
    expect(api.updateLanguage).toHaveBeenCalledWith('EN');
  });

  it('sends Chinese users the English emails', async () => {
    await alignLanguage('FR', '?lang=zh-Hant');
    expect(api.updateLanguage).toHaveBeenCalledWith('EN');
    api.updateLanguage.mockClear();
    await alignLanguage('FR', '?lang=zh-Hans');
    expect(api.updateLanguage).toHaveBeenCalledWith('EN');
  });

  it('prefers a ?lang= link, and ignores unknown languages', async () => {
    chosenHere('en');
    rememberLanguageChoice('it');
    await alignLanguage('FR', '?lang=de');
    expect(api.updateLanguage).toHaveBeenCalledWith('DE');

    api.updateLanguage.mockClear();
    paraglide.locale = 'fr';
    await alignLanguage('FR', '?lang=sv');
    expect(api.updateLanguage).not.toHaveBeenCalled();
  });
});
