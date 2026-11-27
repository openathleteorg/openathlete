import { EmailLanguage } from '@openathlete/shared';

import { WEBSITE_LOCALES } from 'src/modules/notification/lifecycle/email-lists';

/** The terms of sale on the website, in the language of the account */
export function termsOfSaleUrl(language: EmailLanguage): string {
  // The website serves English without a prefix
  const prefix = language === 'EN' ? '' : `/${WEBSITE_LOCALES[language]}`;
  return `https://openathlete.org${prefix}/terms-of-sale`;
}

/**
 * What the customer ticks on the Stripe payment page: the terms of sale,
 * and the express request to start at once within the withdrawal period.
 * The same sentence as the app's own checkbox, with the link in it (Stripe
 * renders Markdown links). One string per session, so in the language of
 * the account.
 */
const MESSAGES: Record<EmailLanguage, (url: string) => string> = {
  FR: (url) =>
    `J'accepte les [conditions générales de vente](${url}) et je demande que mon abonnement commence tout de suite. Si je me rétracte sous 14 jours, je suis remboursé, hors période déjà écoulée.`,
  EN: (url) =>
    `I accept the [terms of sale](${url}) and ask for my subscription to start right away. If I withdraw within 14 days, I am refunded except for the time already used.`,
  IT: (url) =>
    `Accetto le [condizioni generali di vendita](${url}) e chiedo che il mio abbonamento inizi subito. Se recedo entro 14 giorni, vengo rimborsato tranne il periodo già trascorso.`,
  ES: (url) =>
    `Acepto las [condiciones generales de venta](${url}) y solicito que mi suscripción empiece de inmediato. Si desisto en un plazo de 14 días, se me reembolsa salvo el periodo ya transcurrido.`,
  PT_BR: (url) =>
    `Aceito os [termos de venda](${url}) e solicito que minha assinatura comece imediatamente. Se eu desistir em até 14 dias, serei reembolsado, exceto pelo tempo já utilizado.`,
  DE: (url) =>
    `Ich akzeptiere die [Verkaufsbedingungen](${url}) und möchte, dass mein Abo sofort beginnt. Wenn ich innerhalb von 14 Tagen widerrufe, wird mir der Betrag abzüglich der bereits genutzten Zeit erstattet.`,
  PL: (url) =>
    `Akceptuję [warunki sprzedaży](${url}) i proszę o natychmiastowe rozpoczęcie subskrypcji. Jeśli odstąpię od umowy w ciągu 14 dni, otrzymam zwrot pomniejszony o czas już wykorzystany.`,
  NL: (url) =>
    `Ik ga akkoord met de [verkoopvoorwaarden](${url}) en vraag om mijn abonnement meteen te laten starten. Als ik binnen 14 dagen herroep, krijg ik mijn geld terug, behalve voor de tijd die al is gebruikt.`,
};

/**
 * The same for a one-time payment, which starts no subscription: the
 * sentence speaks of the perks instead.
 */
const ONCE_MESSAGES: Record<EmailLanguage, (url: string) => string> = {
  FR: (url) =>
    `J'accepte les [conditions générales de vente](${url}) et je demande que mes avantages commencent tout de suite. Si je me rétracte sous 14 jours, je suis remboursé, hors période déjà écoulée.`,
  EN: (url) =>
    `I accept the [terms of sale](${url}) and ask for my perks to start right away. If I withdraw within 14 days, I am refunded except for the time already used.`,
  IT: (url) =>
    `Accetto le [condizioni generali di vendita](${url}) e chiedo che i miei vantaggi inizino subito. Se recedo entro 14 giorni, vengo rimborsato tranne il periodo già trascorso.`,
  ES: (url) =>
    `Acepto las [condiciones generales de venta](${url}) y solicito que mis ventajas empiecen de inmediato. Si desisto en un plazo de 14 días, se me reembolsa salvo el periodo ya transcurrido.`,
  PT_BR: (url) =>
    `Aceito os [termos de venda](${url}) e solicito que minhas vantagens comecem imediatamente. Se eu desistir em até 14 dias, serei reembolsado, exceto pelo tempo já utilizado.`,
  DE: (url) =>
    `Ich akzeptiere die [Verkaufsbedingungen](${url}) und möchte, dass meine Vorteile sofort beginnen. Wenn ich innerhalb von 14 Tagen widerrufe, wird mir der Betrag abzüglich der bereits genutzten Zeit erstattet.`,
  PL: (url) =>
    `Akceptuję [warunki sprzedaży](${url}) i proszę o natychmiastowe uruchomienie korzyści. Jeśli odstąpię od umowy w ciągu 14 dni, otrzymam zwrot pomniejszony o czas już wykorzystany.`,
  NL: (url) =>
    `Ik ga akkoord met de [verkoopvoorwaarden](${url}) en vraag om mijn voordelen meteen te laten ingaan. Als ik binnen 14 dagen herroep, krijg ik mijn geld terug, behalve voor de tijd die al is gebruikt.`,
};

/** Stripe refuses a custom text longer than this */
export const CHECKOUT_TERMS_MAX_LENGTH = 1200;

export function checkoutTermsMessage(
  language: EmailLanguage,
  once = false,
): string {
  return (once ? ONCE_MESSAGES : MESSAGES)[language](termsOfSaleUrl(language));
}
