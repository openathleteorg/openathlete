import Stripe from 'stripe';

import {
  EmailLanguage,
  OFFERS,
  ONCE_PAYMENT_MONTHS,
  Offer,
  OrganisationBilling,
} from '@openathlete/shared';

/** The language of the Stripe payment page, from the account's */
export const STRIPE_LOCALES: Record<
  EmailLanguage,
  Stripe.Checkout.SessionCreateParams.Locale
> = {
  EN: 'en',
  FR: 'fr',
  IT: 'it',
  ES: 'es',
  PT_BR: 'pt-BR',
  DE: 'de',
  PL: 'pl',
  NL: 'nl',
};

/** What is bought, as the payment page says it under its button */
export type CheckoutPurchase =
  | { kind: 'supporter' }
  | { kind: 'supporter-once'; endsAt: Date }
  | { kind: 'coach' | 'coach-pro'; trialEndsAt?: Date }
  | { kind: 'club' }
  | { kind: 'organisation'; athletes: number; billing: OrganisationBilling };

interface Texts {
  supporter: string;
  /** With the day the support will end, a second payment included */
  once: (months: number, date: string) => string;
  coach: (athletes: number) => string;
  coachPro: string;
  club: (athletes: number) => string;
  /** Organisation, and how it is billed (prices before VAT) */
  organisation: (athletes: number) => string;
  organisationBilling: Record<OrganisationBilling, string>;
  /** Paid during the Coach trial: charged only when it ends */
  trial: (date: string) => string;
}

const LOCALES: Record<EmailLanguage, string> = {
  EN: 'en-GB',
  FR: 'fr-FR',
  IT: 'it-IT',
  ES: 'es-ES',
  PT_BR: 'pt-BR',
  DE: 'de-DE',
  PL: 'pl-PL',
  NL: 'nl-NL',
};

const TEXTS: Record<EmailLanguage, Texts> = {
  FR: {
    supporter:
      "Supporter : l'IA sur nos clés, le Labo et l'avant-première. Résiliable à tout moment depuis l'application.",
    once: (months, date) =>
      `${months} mois de Supporter, jusqu'au ${date}, sans abonnement ni renouvellement.`,
    coach: (athletes) =>
      `Coach : jusqu'à ${athletes} athlètes, avec les outils du coach. Résiliable à tout moment depuis l'application.`,
    coachPro:
      "Coach Pro : autant d'athlètes que vous voulez, avec les outils du coach. Résiliable à tout moment depuis l'application.",
    club: (athletes) =>
      `Plan Club pour tout le club : jusqu'à ${athletes} athlètes et autant d'entraîneurs que nécessaire, renouvelé chaque année.`,
    organisation: (athletes) =>
      `Organisation pour toute la structure : jusqu'à ${athletes} athlètes, entraîneurs illimités, sans commission. Prix hors TVA.`,
    organisationBilling: {
      monthly:
        'Engagement de 12 mois, payé chaque mois, renouvelé chaque année.',
      yearly: "12 mois payés d'avance, renouvelés chaque année.",
      flexible: 'Payé chaque mois, sans engagement.',
    },
    trial: (date) =>
      `Votre essai continue : rien n'est prélevé avant le ${date}.`,
  },
  EN: {
    supporter:
      'Supporter: AI on our keys, the Lab and early access. Cancel at any time from the app.',
    once: (months, date) =>
      `${months} months of Supporter, until ${date}, with no subscription and no renewal.`,
    coach: (athletes) =>
      `Coach: up to ${athletes} athletes, with the coach tools. Cancel at any time from the app.`,
    coachPro:
      'Coach Pro: as many athletes as you like, with the coach tools. Cancel at any time from the app.',
    club: (athletes) =>
      `Club plan for the whole club: up to ${athletes} athletes and as many coaches as needed, renewed every year.`,
    organisation: (athletes) =>
      `Organisation for the whole structure: up to ${athletes} athletes, unlimited coaches, no commission. Prices exclude VAT.`,
    organisationBilling: {
      monthly: '12-month commitment, billed monthly, renewed every year.',
      yearly: '12 months paid upfront, renewed every year.',
      flexible: 'Billed monthly, no commitment.',
    },
    trial: (date) => `Your trial goes on: nothing is charged before ${date}.`,
  },
  IT: {
    supporter:
      "Supporter: l'IA sulle nostre chiavi, il Lab e l'accesso in anteprima. Disdici quando vuoi dall'app.",
    once: (months, date) =>
      `${months} mesi di Supporter, fino al ${date}, senza abbonamento né rinnovo.`,
    coach: (athletes) =>
      `Coach: fino a ${athletes} atleti, con gli strumenti del coach. Disdici quando vuoi dall'app.`,
    coachPro:
      "Coach Pro: tutti gli atleti che vuoi, con gli strumenti del coach. Disdici quando vuoi dall'app.",
    club: (athletes) =>
      `Piano Club per tutto il club: fino a ${athletes} atleti e tutti gli allenatori necessari, rinnovato ogni anno.`,
    organisation: (athletes) =>
      `Organisation per tutta la struttura: fino a ${athletes} atleti, allenatori illimitati, nessuna commissione. Prezzi IVA esclusa.`,
    organisationBilling: {
      monthly: 'Impegno di 12 mesi, pagato ogni mese, rinnovato ogni anno.',
      yearly: '12 mesi pagati in anticipo, rinnovati ogni anno.',
      flexible: 'Pagato ogni mese, senza impegno.',
    },
    trial: (date) =>
      `La tua prova continua: nulla viene addebitato prima del ${date}.`,
  },
  ES: {
    supporter:
      'Supporter: la IA con nuestras claves, el Lab y el acceso anticipado. Cancela cuando quieras desde la app.',
    once: (months, date) =>
      `${months} meses de Supporter, hasta el ${date}, sin suscripción ni renovación.`,
    coach: (athletes) =>
      `Coach: hasta ${athletes} atletas, con las herramientas del coach. Cancela cuando quieras desde la app.`,
    coachPro:
      'Coach Pro: todos los atletas que quieras, con las herramientas del coach. Cancela cuando quieras desde la app.',
    club: (athletes) =>
      `Plan Club para todo el club: hasta ${athletes} atletas y todos los entrenadores necesarios, renovado cada año.`,
    organisation: (athletes) =>
      `Organisation para toda la estructura: hasta ${athletes} atletas, entrenadores ilimitados, sin comisión. Precios sin IVA.`,
    organisationBilling: {
      monthly: 'Compromiso de 12 meses, pagado cada mes, renovado cada año.',
      yearly: '12 meses pagados por adelantado, renovados cada año.',
      flexible: 'Pagado cada mes, sin compromiso.',
    },
    trial: (date) => `Tu prueba continúa: no se cobra nada antes del ${date}.`,
  },
  PT_BR: {
    supporter:
      'Supporter: a IA com nossas chaves, o Lab e o acesso antecipado. Cancele quando quiser pelo app.',
    once: (months, date) =>
      `${months} meses de Supporter, até ${date}, sem assinatura nem renovação.`,
    coach: (athletes) =>
      `Coach: até ${athletes} atletas, com as ferramentas do coach. Cancele quando quiser pelo app.`,
    coachPro:
      'Coach Pro: quantos atletas você quiser, com as ferramentas do coach. Cancele quando quiser pelo app.',
    club: (athletes) =>
      `Plano Club para o clube inteiro: até ${athletes} atletas e quantos treinadores forem necessários, renovado a cada ano.`,
    organisation: (athletes) =>
      `Organisation para toda a estrutura: até ${athletes} atletas, treinadores ilimitados, sem comissão. Preços sem impostos.`,
    organisationBilling: {
      monthly: 'Compromisso de 12 meses, pago todo mês, renovado a cada ano.',
      yearly: '12 meses pagos adiantado, renovados a cada ano.',
      flexible: 'Pago todo mês, sem compromisso.',
    },
    trial: (date) => `Seu teste continua: nada é cobrado antes de ${date}.`,
  },
  DE: {
    supporter:
      'Supporter: KI über unsere Schlüssel, das Lab und früher Zugang. Jederzeit in der App kündbar.',
    once: (months, date) =>
      `${months} Monate Supporter, bis zum ${date}, ohne Abo und ohne Verlängerung.`,
    coach: (athletes) =>
      `Coach: bis zu ${athletes} Athleten, mit den Coach-Tools. Jederzeit in der App kündbar.`,
    coachPro:
      'Coach Pro: so viele Athleten, wie du willst, mit den Coach-Tools. Jederzeit in der App kündbar.',
    club: (athletes) =>
      `Club-Tarif für den ganzen Verein: bis zu ${athletes} Athleten und beliebig viele Trainer, jährlich verlängert.`,
    organisation: (athletes) =>
      `Organisation für die ganze Struktur: bis zu ${athletes} Athleten, unbegrenzt viele Trainer, keine Provision. Preise zzgl. MwSt.`,
    organisationBilling: {
      monthly: '12 Monate Laufzeit, monatlich bezahlt, jährlich verlängert.',
      yearly: '12 Monate im Voraus bezahlt, jährlich verlängert.',
      flexible: 'Monatlich bezahlt, ohne Mindestlaufzeit.',
    },
    trial: (date) =>
      `Deine Testphase läuft weiter: Vor dem ${date} wird nichts abgebucht.`,
  },
  PL: {
    supporter:
      'Supporter: AI na naszych kluczach, Lab i wcześniejszy dostęp. Możesz anulować w dowolnym momencie w aplikacji.',
    once: (months, date) =>
      `${months} miesięcy Supportera, do ${date}, bez subskrypcji i bez odnawiania.`,
    coach: (athletes) =>
      `Coach: do ${athletes} zawodników, z narzędziami trenera. Możesz anulować w dowolnym momencie w aplikacji.`,
    coachPro:
      'Coach Pro: dowolna liczba zawodników, z narzędziami trenera. Możesz anulować w dowolnym momencie w aplikacji.',
    club: (athletes) =>
      `Plan Club dla całego klubu: do ${athletes} zawodników i dowolna liczba trenerów, odnawiany co roku.`,
    organisation: (athletes) =>
      `Organisation dla całej struktury: do ${athletes} sportowców, bez limitu trenerów, bez prowizji. Ceny netto (bez VAT).`,
    organisationBilling: {
      monthly:
        'Zobowiązanie na 12 miesięcy, płatne co miesiąc, odnawiane co roku.',
      yearly: '12 miesięcy płatnych z góry, odnawiane co roku.',
      flexible: 'Płatne co miesiąc, bez zobowiązania.',
    },
    trial: (date) =>
      `Twój okres próbny trwa dalej: nic nie zostanie pobrane przed ${date}.`,
  },
  NL: {
    supporter:
      'Supporter: AI via onze sleutels, het Lab en vroege toegang. Op elk moment op te zeggen in de app.',
    once: (months, date) =>
      `${months} maanden Supporter, tot ${date}, zonder abonnement en zonder verlenging.`,
    coach: (athletes) =>
      `Coach: tot ${athletes} atleten, met de coachtools. Op elk moment op te zeggen in de app.`,
    coachPro:
      'Coach Pro: zoveel atleten als je wilt, met de coachtools. Op elk moment op te zeggen in de app.',
    club: (athletes) =>
      `Club-abonnement voor de hele club: tot ${athletes} atleten en zoveel trainers als nodig, elk jaar verlengd.`,
    organisation: (athletes) =>
      `Organisation voor de hele structuur: tot ${athletes} atleten, onbeperkt trainers, geen commissie. Prijzen exclusief btw.`,
    organisationBilling: {
      monthly:
        'Verbintenis van 12 maanden, maandelijks betaald, elk jaar verlengd.',
      yearly: '12 maanden vooruitbetaald, elk jaar verlengd.',
      flexible: 'Maandelijks betaald, zonder verbintenis.',
    },
    trial: (date) =>
      `Je proefperiode loopt door: er wordt niets afgeschreven vóór ${date}.`,
  },
};

const longDate = (language: EmailLanguage, date: Date) =>
  new Intl.DateTimeFormat(LOCALES[language], {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(date);

/**
 * The sentence under the button of the Stripe payment page: what the
 * purchase gives, in the language of the account. Stripe shows the
 * product's own description in one language only, and for a one-time
 * payment nothing but the amount.
 */
export function checkoutSubmitMessage(
  language: EmailLanguage,
  purchase: CheckoutPurchase,
): string {
  const t = TEXTS[language];
  switch (purchase.kind) {
    case 'supporter':
      return t.supporter;
    case 'supporter-once':
      return t.once(ONCE_PAYMENT_MONTHS, longDate(language, purchase.endsAt));
    case 'club':
      return t.club(OFFERS[Offer.CLUB].maxClubAthletes ?? 0);
    case 'organisation':
      return `${t.organisation(purchase.athletes)} ${t.organisationBilling[purchase.billing]}`;
    case 'coach':
    case 'coach-pro': {
      const plan =
        purchase.kind === 'coach'
          ? t.coach(OFFERS[Offer.COACH].maxCoachedAthletes ?? 0)
          : t.coachPro;
      if (!purchase.trialEndsAt) return plan;
      return `${t.trial(longDate(language, purchase.trialEndsAt))} ${plan}`;
    }
  }
}
