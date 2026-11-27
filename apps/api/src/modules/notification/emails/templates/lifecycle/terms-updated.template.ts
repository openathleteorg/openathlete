import type { EmailLanguage } from '@openathlete/shared';

import { button, note, paragraph, signature } from '../../core/blocks';
import { formatDay } from '../../core/format';
import { renderEmail } from '../../core/layout';
import { LifecycleEmail, LifecycleEmailProps, greeting } from './common';

/**
 * What changed in the version of the terms of sale this email announces,
 * in one sentence. Rewritten with each new TERMS_OF_SALE_VERSION: a test
 * fails until TERMS_CHANGES_VERSION follows it.
 */
export const TERMS_CHANGES_VERSION = '2027-05-15';

const translations = {
  FR: {
    subject: 'les conditions de vente de votre abonnement changent',
    preview: 'Ce qui change, et à partir de quand.',
    intro: (date: string) =>
      `Vous êtes abonné à OpenAthlete : je vous dois de vous prévenir quand les conditions générales de vente changent. Une nouvelle version est en ligne depuis le ${date}.`,
    changes:
      "Ce qui change : le plan Club, que le propriétaire d'un club prend pour son club, entre dans ces conditions, avec son prix, son paiement en ligne et son renouvellement annuel. Pour votre abonnement, rien ne change : ni ce qu'il comprend, ni son prix.",
    when: 'Pour vous, cette version s’appliquera à partir de votre prochain renouvellement, au plus tôt 30 jours après ce message. Vous n’avez rien à faire. Si elle ne vous convient pas, vous pouvez résilier à tout moment depuis Réglages > Abonnement.',
    button: 'Lire les conditions de vente',
    manage: 'Gérer mon abonnement',
  },
  EN: {
    subject: 'the terms of sale of your subscription are changing',
    preview: 'What changes, and from when.',
    intro: (date: string) =>
      `You subscribe to OpenAthlete: I owe you a word when the terms of sale change. A new version has been online since ${date}.`,
    changes:
      'What changes: the Club plan, which the owner of a club takes for their club, joins these terms, with its price, its online payment and its yearly renewal. Nothing changes for your subscription: neither what it includes nor its price.',
    when: 'For you, this version applies from your next renewal, at the earliest 30 days after this message. There is nothing to do. If it does not suit you, you can cancel at any time from Settings > Subscription.',
    button: 'Read the terms of sale',
    manage: 'Manage my subscription',
  },
  IT: {
    subject: 'le condizioni di vendita del tuo abbonamento cambiano',
    preview: 'Cosa cambia, e da quando.',
    intro: (date: string) =>
      `Sei abbonato a OpenAthlete: ti devo un avviso quando le condizioni generali di vendita cambiano. Una nuova versione è online dal ${date}.`,
    changes:
      'Cosa cambia: il piano Club, che il proprietario di un club sottoscrive per il suo club, entra in queste condizioni, con il suo prezzo, il pagamento online e il rinnovo annuale. Per il tuo abbonamento non cambia nulla: né ciò che include né il prezzo.',
    when: 'Per te, questa versione si applicherà dal prossimo rinnovo, non prima di 30 giorni da questo messaggio. Non devi fare nulla. Se non ti va bene, puoi disdire quando vuoi da Impostazioni > Abbonamento.',
    button: 'Leggi le condizioni di vendita',
    manage: 'Gestisci il mio abbonamento',
  },
  ES: {
    subject: 'cambian las condiciones de venta de tu suscripción',
    preview: 'Qué cambia y desde cuándo.',
    intro: (date: string) =>
      `Tienes una suscripción a OpenAthlete: te debo un aviso cuando cambian las condiciones generales de venta. Hay una nueva versión en línea desde el ${date}.`,
    changes:
      'Qué cambia: el plan Club, que el propietario de un club contrata para su club, entra en estas condiciones, con su precio, su pago en línea y su renovación anual. Para tu suscripción no cambia nada: ni lo que incluye ni su precio.',
    when: 'Para ti, esta versión se aplicará a partir de tu próxima renovación, como pronto 30 días después de este mensaje. No tienes que hacer nada. Si no te conviene, puedes cancelar cuando quieras desde Ajustes > Suscripción.',
    button: 'Leer las condiciones de venta',
    manage: 'Gestionar mi suscripción',
  },
  PT_BR: {
    subject: 'os termos de venda da sua assinatura estão mudando',
    preview: 'O que muda, e a partir de quando.',
    intro: (date: string) =>
      `Você assina o OpenAthlete: devo avisar quando os termos de venda mudam. Uma nova versão está no ar desde ${date}.`,
    changes:
      'O que muda: o plano Club, que o proprietário de um clube contrata para o seu clube, entra nestas condições, com seu preço, seu pagamento online e sua renovação anual. Para a sua assinatura, nada muda: nem o que ela inclui, nem o preço.',
    when: 'Para você, esta versão vale a partir da próxima renovação, no mínimo 30 dias depois desta mensagem. Você não precisa fazer nada. Se não concordar, pode cancelar quando quiser em Configurações > Assinatura.',
    button: 'Ler os termos de venda',
    manage: 'Gerenciar minha assinatura',
  },
  DE: {
    subject: 'die Verkaufsbedingungen deines Abos ändern sich',
    preview: 'Was sich ändert und ab wann.',
    intro: (date: string) =>
      `Du hast ein OpenAthlete-Abo: Ich bin dir eine Nachricht schuldig, wenn sich die Verkaufsbedingungen ändern. Seit dem ${date} ist eine neue Fassung online.`,
    changes:
      'Was sich ändert: Der Club-Tarif, den der Inhaber eines Vereins für seinen Verein abschließt, wird in diese Bedingungen aufgenommen, mit seinem Preis, der Online-Zahlung und der jährlichen Verlängerung. Für dein Abonnement ändert sich nichts: weder der Umfang noch der Preis.',
    when: 'Für dich gilt diese Fassung ab deiner nächsten Verlängerung, frühestens 30 Tage nach dieser Nachricht. Du musst nichts tun. Wenn sie dir nicht passt, kannst du jederzeit unter Einstellungen > Abo kündigen.',
    button: 'Verkaufsbedingungen lesen',
    manage: 'Mein Abo verwalten',
  },
  PL: {
    subject: 'zmieniają się warunki sprzedaży Twojej subskrypcji',
    preview: 'Co się zmienia i od kiedy.',
    intro: (date: string) =>
      `Masz subskrypcję OpenAthlete: jestem Ci winien informację, gdy zmieniają się warunki sprzedaży. Nowa wersja jest dostępna od ${date}.`,
    changes:
      'Co się zmienia: plan Club, który właściciel klubu wykupuje dla swojego klubu, zostaje objęty tymi warunkami, wraz z ceną, płatnością online i corocznym odnawianiem. W Twojej subskrypcji nic się nie zmienia: ani jej zakres, ani cena.',
    when: 'Dla Ciebie ta wersja zacznie obowiązywać od najbliższego odnowienia, najwcześniej 30 dni po tej wiadomości. Nie musisz nic robić. Jeśli Ci nie odpowiada, możesz zrezygnować w każdej chwili w Ustawienia > Subskrypcja.',
    button: 'Przeczytaj warunki sprzedaży',
    manage: 'Zarządzaj subskrypcją',
  },
  NL: {
    subject: 'de verkoopvoorwaarden van je abonnement veranderen',
    preview: 'Wat er verandert, en vanaf wanneer.',
    intro: (date: string) =>
      `Je hebt een abonnement op OpenAthlete: ik ben je een bericht verschuldigd wanneer de verkoopvoorwaarden veranderen. Sinds ${date} staat er een nieuwe versie online.`,
    changes:
      'Wat verandert: het Club-abonnement, dat de eigenaar van een club voor zijn club afsluit, wordt in deze voorwaarden opgenomen, met de prijs, de online betaling en de jaarlijkse verlenging. Voor jouw abonnement verandert er niets: niet wat het omvat en niet de prijs.',
    when: 'Voor jou geldt deze versie vanaf je volgende verlenging, op zijn vroegst 30 dagen na dit bericht. Je hoeft niets te doen. Als ze je niet bevalt, kun je altijd opzeggen via Instellingen > Abonnement.',
    button: 'Verkoopvoorwaarden lezen',
    manage: 'Mijn abonnement beheren',
  },
} satisfies Record<EmailLanguage, unknown>;

/**
 * Tells a subscriber that the terms of sale changed, what changed and from
 * when it applies to them: the notice the terms themselves promise, at
 * least 30 days before the renewal the new version governs.
 */
export function buildTermsUpdatedEmail(
  props: LifecycleEmailProps & {
    /** The day the new version went online */
    since: Date;
    termsUrl: string;
    subscriptionUrl: string;
  },
): LifecycleEmail {
  const t = translations[props.language];
  return {
    subject: t.subject,
    ...renderEmail({
      language: props.language,
      title: t.subject,
      preview: t.preview,
      footer: props.footer,
      variant: 'letter',
      blocks: [
        paragraph(greeting(props.language, props.name)),
        paragraph(t.intro(formatDay(props.language, props.since))),
        paragraph(t.changes),
        paragraph(t.when),
        button({ href: props.termsUrl, label: t.button }),
        note({ href: props.subscriptionUrl, label: t.manage }),
        signature(props.signature),
      ],
    }),
  };
}
