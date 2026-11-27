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
export const TERMS_CHANGES_VERSION = '2026-12-15';

const translations = {
  FR: {
    subject: 'les conditions de vente de votre abonnement changent',
    preview: 'Ce qui change, et à partir de quand.',
    intro: (date: string) =>
      `Vous êtes abonné à OpenAthlete : je vous dois de vous prévenir quand les conditions générales de vente changent. Une nouvelle version est en ligne depuis le ${date}.`,
    changes:
      "Ce qui change : on peut désormais soutenir OpenAthlete par un paiement unique, sans abonnement, ou s'abonner depuis l'application Android via Google Play ; et la case par laquelle on accepte les conditions peut se trouver sur la page de paiement, et non plus seulement dans l'application. Pour votre abonnement, rien ne change : ni le prix, ni la résiliation à tout moment, ni le droit de rétractation de 14 jours.",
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
      'What changes: OpenAthlete can now also be supported with a one-time payment, without a subscription, or subscribed to from the Android app through Google Play; and the checkbox that accepts the terms may be on the payment page, no longer only in the app. Nothing changes for your subscription: not the price, not cancelling at any time, not the 14-day right of withdrawal.',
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
      "Cosa cambia: ora si può sostenere OpenAthlete anche con un pagamento unico, senza abbonamento, oppure abbonarsi dall'app Android tramite Google Play; e la casella con cui si accettano le condizioni può trovarsi nella pagina di pagamento, non più soltanto nell'app. Per il tuo abbonamento non cambia nulla: né il prezzo, né la disdetta in qualsiasi momento, né il diritto di recesso di 14 giorni.",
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
      'Qué cambia: ahora también se puede apoyar a OpenAthlete con un pago único, sin suscripción, o suscribirse desde la app de Android a través de Google Play; y la casilla con la que se aceptan las condiciones puede estar en la página de pago, ya no solo en la app. Para tu suscripción no cambia nada: ni el precio, ni la cancelación en cualquier momento, ni el derecho de desistimiento de 14 días.',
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
      'O que muda: agora também é possível apoiar o OpenAthlete com um pagamento único, sem assinatura, ou assinar pelo app Android via Google Play; e a caixa que aceita as condições pode estar na página de pagamento, não mais apenas no app. Para a sua assinatura nada muda: nem o preço, nem o cancelamento a qualquer momento, nem o direito de arrependimento de 14 dias.',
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
      'Was sich ändert: OpenAthlete lässt sich jetzt auch mit einer einmaligen Zahlung unterstützen, ohne Abo, oder in der Android-App über Google Play abonnieren; und das Kästchen, mit dem man die Bedingungen akzeptiert, kann auf der Zahlungsseite stehen, nicht mehr nur in der App. Für dein Abo ändert sich nichts: weder der Preis noch die jederzeitige Kündigung noch das 14-tägige Widerrufsrecht.',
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
      'Co się zmienia: OpenAthlete można teraz wesprzeć także jednorazową płatnością, bez subskrypcji, albo wykupić subskrypcję w aplikacji na Androida przez Google Play; a pole akceptacji warunków może znajdować się na stronie płatności, nie tylko w aplikacji. W Twojej subskrypcji nic się nie zmienia: ani cena, ani możliwość rezygnacji w każdej chwili, ani 14-dniowe prawo odstąpienia od umowy.',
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
      'Wat er verandert: je kunt OpenAthlete nu ook steunen met een eenmalige betaling, zonder abonnement, of je abonneren vanuit de Android-app via Google Play; en het vakje waarmee je de voorwaarden accepteert kan op de betaalpagina staan, niet meer alleen in de app. Voor je abonnement verandert er niets: niet de prijs, niet het opzeggen op elk moment, niet het herroepingsrecht van 14 dagen.',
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
