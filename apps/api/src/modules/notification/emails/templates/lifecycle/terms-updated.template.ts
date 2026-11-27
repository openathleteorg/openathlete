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
export const TERMS_CHANGES_VERSION = '2027-01-15';

const translations = {
  FR: {
    subject: 'les conditions de vente de votre abonnement changent',
    preview: 'Ce qui change, et à partir de quand.',
    intro: (date: string) =>
      `Vous êtes abonné à OpenAthlete : je vous dois de vous prévenir quand les conditions générales de vente changent. Une nouvelle version est en ligne depuis le ${date}.`,
    changes:
      "Ce qui change : deux abonnements pour les entraîneurs arrivent, Coach et Coach Pro, avec un essai gratuit de 30 jours ; créer un club devient gratuit ; et l'abonnement Supporter pris à partir de cette date ne comprend plus le coaching illimité ni les outils avancés du coach. Pour votre abonnement, rien ne change : vous gardez tout ce qu'il comprenait, athlètes illimités et outils du coach compris, au même prix, tant qu'il court.",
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
      'What changes: two subscriptions for coaches arrive, Coach and Coach Pro, with a free 30-day trial; creating a club becomes free; and a Supporter subscription taken from that date no longer includes unlimited coaching or the advanced coach tools. Nothing changes for your subscription: you keep everything it included, unlimited athletes and coach tools among them, at the same price, for as long as it runs.',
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
      "Cosa cambia: arrivano due abbonamenti per gli allenatori, Coach e Coach Pro, con una prova gratuita di 30 giorni; creare un club diventa gratuito; e l'abbonamento Supporter sottoscritto da quella data non comprende più gli atleti illimitati né gli strumenti avanzati per i coach. Per il tuo abbonamento non cambia nulla: conservi tutto ciò che comprendeva, atleti illimitati e strumenti per i coach inclusi, allo stesso prezzo, finché è attivo.",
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
      'Qué cambia: llegan dos suscripciones para entrenadores, Coach y Coach Pro, con una prueba gratuita de 30 días; crear un club pasa a ser gratis; y la suscripción Supporter contratada a partir de esa fecha ya no incluye los atletas ilimitados ni las herramientas avanzadas del entrenador. Para tu suscripción no cambia nada: conservas todo lo que incluía, atletas ilimitados y herramientas del entrenador incluidos, al mismo precio, mientras siga activa.',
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
      'O que muda: chegam duas assinaturas para treinadores, Coach e Coach Pro, com um teste gratuito de 30 dias; criar um clube passa a ser gratuito; e a assinatura Supporter feita a partir dessa data não inclui mais atletas ilimitados nem as ferramentas avançadas do treinador. Para a sua assinatura, nada muda: você mantém tudo o que ela incluía, atletas ilimitados e ferramentas do treinador inclusive, pelo mesmo preço, enquanto ela estiver ativa.',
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
      'Was sich ändert: Es kommen zwei Abonnements für Coaches, Coach und Coach Pro, mit einer kostenlosen 30-Tage-Testphase; einen Verein zu gründen wird kostenlos; und ein ab diesem Datum abgeschlossenes Supporter-Abonnement umfasst weder unbegrenzt viele Athleten noch die erweiterten Coach-Werkzeuge. Für dein Abonnement ändert sich nichts: Du behältst alles, was es umfasste, einschließlich unbegrenzt vieler Athleten und der Coach-Werkzeuge, zum selben Preis, solange es läuft.',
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
      'Co się zmienia: pojawiają się dwie subskrypcje dla trenerów, Coach i Coach Pro, z bezpłatnym 30-dniowym okresem próbnym; założenie klubu staje się bezpłatne; a subskrypcja Supporter wykupiona od tej daty nie obejmuje już nieograniczonej liczby zawodników ani zaawansowanych narzędzi trenera. W Twojej subskrypcji nic się nie zmienia: zachowujesz wszystko, co obejmowała, w tym nieograniczoną liczbę zawodników i narzędzia trenera, w tej samej cenie, dopóki trwa.',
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
      'Wat verandert: er komen twee abonnementen voor coaches, Coach en Coach Pro, met een gratis proefperiode van 30 dagen; een club aanmaken wordt gratis; en een Supporter-abonnement dat vanaf die datum wordt afgesloten omvat geen onbeperkt aantal atleten en geen geavanceerde coachtools meer. Voor jouw abonnement verandert er niets: je houdt alles wat het omvatte, inclusief onbeperkt atleten en de coachtools, voor dezelfde prijs, zolang het loopt.',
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
