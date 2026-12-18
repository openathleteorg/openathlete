import { EmailLanguage } from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';

import { button, heading, note, paragraph } from '../core/blocks';
import { formatFullDay } from '../core/format';
import { renderEmail } from '../core/layout';

const translations = {
  ES: {
    title: 'Gracias por apoyar OpenAthlete',
    preview: 'Ya eres Supporter',
    greeting: (name?: string) =>
      name
        ? `Hola, ${name}. Gracias por apoyar OpenAthlete.`
        : 'Gracias por apoyar OpenAthlete.',
    perks:
      'Como Supporter, tienes la IA incluida cada semana, en un uso razonable, sin necesidad de clave propia, y todas las ventajas Supporter.',
    coach: {
      preview: 'Ya tienes el plan Coach',
      perks: (limit: number) =>
        `Con el plan Coach puedes entrenar hasta ${limit} atletas con las herramientas de entrenador, y tienes todas las ventajas Supporter, IA incluida.`,
    },
    coachPro: {
      preview: 'Ya tienes el plan Coach Pro',
      perks:
        'Con el plan Coach Pro puedes entrenar a tantos atletas como quieras con las herramientas de entrenador, y tienes todas las ventajas Supporter, IA incluida.',
    },
    organisation: {
      preview: 'Tu estructura tiene Organisation',
      perks: (club: string, limit: number) =>
        `${club} tiene ahora Organisation: hasta ${limit} atletas, entrenadores ilimitados, y tus entrenadores siguen a tus atletas sin que cuente en su propio límite.`,
      contribution: (price: string, monthly: boolean) =>
        `El plan: ${price} sin IVA ${monthly ? 'al mes' : 'al año'}.`,
    },
    club: {
      preview: 'Tu club tiene el plan Club',
      perks: (club: string, limit: number) =>
        `${club} tiene ahora el plan Club: hasta ${limit} atletas, tantos entrenadores como quieras y las herramientas de coach para todo el staff.`,
      contribution: (price: string) =>
        `El plan: ${price} al año, renovado cada año.`,
      description:
        'La factura va a nombre del club. Puedes encontrarla, cambiar de medio de pago o cancelar en cualquier momento desde la página del club.',
      buttonLabel: 'Ver el plan del club',
    },
    /** A plan that starts with days without a charge */
    firstCharge: (price: string, yearly: boolean, date: string) =>
      `No se cobra nada antes del ${date}: ${price} ${yearly ? 'al año' : 'al mes'} a partir de ese día. Hasta entonces, cancelas con un clic desde la aplicación.`,
    contribution: (price: string, yearly: boolean) =>
      `Tu apoyo: ${price} ${yearly ? 'al año' : 'al mes'}.`,
    description:
      'Tu apoyo financia el desarrollo de un proyecto abierto e independiente. Puedes gestionar la facturación o cancelar en cualquier momento.',
    once: {
      contribution: (price: string, date: string) =>
        `Tu apoyo: ${price}, una sola vez. Eres Supporter hasta el ${date}: nada se renueva solo, y no hay nada que cancelar.`,
      description:
        'Tu apoyo financia el desarrollo de un proyecto abierto e independiente. Tu factura está en la aplicación.',
      buttonLabel: 'Ver mi apoyo',
    },
    buttonLabel: 'Gestionar suscripción',
    helpNote:
      'Si tienes preguntas, responde a este correo y te contestaremos pronto.',
  },
  FR: {
    title: 'Merci de soutenir OpenAthlete',
    preview: 'Vous êtes Supporter',
    greeting: (name?: string) =>
      name
        ? `Bonjour ${name}, merci de soutenir OpenAthlete.`
        : 'Merci de soutenir OpenAthlete.',
    perks:
      "En tant que Supporter, l'IA est incluse chaque semaine, dans un usage raisonnable, sans clé à fournir, avec tous les avantages Supporter.",
    coach: {
      preview: 'Vous avez le plan Coach',
      perks: (limit: number) =>
        `Avec le plan Coach, vous coachez jusqu'à ${limit} athlètes avec les outils coach, et vous avez tous les avantages Supporter, IA comprise.`,
    },
    coachPro: {
      preview: 'Vous avez le plan Coach Pro',
      perks:
        "Avec le plan Coach Pro, vous coachez autant d'athlètes que vous voulez avec les outils coach, et vous avez tous les avantages Supporter, IA comprise.",
    },
    organisation: {
      preview: 'Votre structure a Organisation',
      perks: (club: string, limit: number) =>
        `${club} a maintenant Organisation : jusqu'à ${limit} athlètes, entraîneurs illimités, et vos entraîneurs suivent vos athlètes sans que cela compte dans leur propre limite.`,
      contribution: (price: string, monthly: boolean) =>
        `Le plan : ${price} HT ${monthly ? 'par mois' : 'par an'}.`,
    },
    club: {
      preview: 'Votre club a le plan Club',
      perks: (club: string, limit: number) =>
        `${club} a maintenant le plan Club : jusqu'à ${limit} athlètes, autant d'entraîneurs que vous voulez, et les outils coach pour tout le staff.`,
      contribution: (price: string) =>
        `Le plan : ${price} par an, renouvelé chaque année.`,
      description:
        'La facture est au nom du club. Vous pouvez la retrouver, changer de moyen de paiement ou résilier à tout moment depuis la page du club.',
      buttonLabel: 'Voir le plan du club',
    },
    /** A plan that starts with days without a charge */
    firstCharge: (price: string, yearly: boolean, date: string) =>
      `Rien n'est prélevé avant le ${date} : ${price} ${yearly ? 'par an' : 'par mois'} à partir de ce jour. D'ici là, vous annulez en un clic depuis l'application.`,
    contribution: (price: string, yearly: boolean) =>
      `Votre soutien : ${price} ${yearly ? 'par an' : 'par mois'}.`,
    description:
      'Votre soutien finance le développement d’un projet ouvert et indépendant. Vous pouvez gérer votre facturation ou résilier à tout moment.',
    once: {
      contribution: (price: string, date: string) =>
        `Votre soutien : ${price}, une seule fois. Vous êtes Supporter jusqu'au ${date} : rien ne se renouvelle tout seul, et il n'y a rien à résilier.`,
      description:
        "Votre soutien finance le développement d’un projet ouvert et indépendant. Votre facture est dans l'application.",
      buttonLabel: 'Voir mon soutien',
    },
    buttonLabel: 'Gérer mon abonnement',
    helpNote:
      'Une question ? Répondez simplement à cet email et nous vous répondrons rapidement.',
  },
  EN: {
    title: 'Thank you for supporting OpenAthlete',
    preview: 'You are now a Supporter',
    greeting: (name?: string) =>
      name
        ? `Hi ${name}, thank you for supporting OpenAthlete.`
        : 'Thank you for supporting OpenAthlete.',
    perks:
      'As a Supporter, AI is included every week, for reasonable use, without a key of your own, along with every Supporter perk.',
    coach: {
      preview: 'You are now on the Coach plan',
      perks: (limit: number) =>
        `With the Coach plan you can coach up to ${limit} athletes with the coach tools, and you have every Supporter perk, AI included.`,
    },
    coachPro: {
      preview: 'You are now on the Coach Pro plan',
      perks:
        'With the Coach Pro plan you can coach as many athletes as you like with the coach tools, and you have every Supporter perk, AI included.',
    },
    organisation: {
      preview: 'Your organisation is on Organisation',
      perks: (club: string, limit: number) =>
        `${club} is now on Organisation: up to ${limit} athletes, unlimited coaches, and your coaches follow your athletes without it counting in their own limit.`,
      contribution: (price: string, monthly: boolean) =>
        `The plan: ${price} excl. VAT ${monthly ? 'a month' : 'a year'}.`,
    },
    club: {
      preview: 'Your club is on the Club plan',
      perks: (club: string, limit: number) =>
        `${club} is now on the Club plan: up to ${limit} athletes, as many coaches as you like, and the coach tools for the whole staff.`,
      contribution: (price: string) =>
        `The plan: ${price} a year, renewed every year.`,
      description:
        'The invoice is in the name of the club. You can find it, change the payment method or cancel at any time from the club page.',
      buttonLabel: 'See the club plan',
    },
    /** A plan that starts with days without a charge */
    firstCharge: (price: string, yearly: boolean, date: string) =>
      `Nothing is charged before ${date}: ${price} ${yearly ? 'a year' : 'a month'} from that day. Until then, you cancel in one click from the app.`,
    contribution: (price: string, yearly: boolean) =>
      `Your support: ${price} ${yearly ? 'a year' : 'a month'}.`,
    description:
      'Your support funds an open and independent project. You can manage billing or cancel at any time.',
    once: {
      contribution: (price: string, date: string) =>
        `Your support: ${price}, once. You are a Supporter until ${date}: nothing renews by itself, and there is nothing to cancel.`,
      description:
        'Your support funds an open and independent project. Your invoice is in the app.',
      buttonLabel: 'See my support',
    },
    buttonLabel: 'Manage subscription',
    helpNote:
      'Questions? Reply to this email and we will get back to you shortly.',
  },
  IT: {
    title: 'Grazie per sostenere OpenAthlete',
    preview: 'Ora sei Supporter',
    greeting: (name?: string) =>
      name
        ? `Ciao ${name}, grazie per sostenere OpenAthlete.`
        : 'Grazie per sostenere OpenAthlete.',
    perks:
      'Come Supporter, l’IA è inclusa ogni settimana, per un uso ragionevole, senza una tua chiave, con tutti i vantaggi Supporter.',
    coach: {
      preview: 'Ora hai il piano Coach',
      perks: (limit: number) =>
        `Con il piano Coach puoi allenare fino a ${limit} atleti con gli strumenti coach, e hai tutti i vantaggi Supporter, IA inclusa.`,
    },
    coachPro: {
      preview: 'Ora hai il piano Coach Pro',
      perks:
        'Con il piano Coach Pro puoi allenare tutti gli atleti che vuoi con gli strumenti coach, e hai tutti i vantaggi Supporter, IA inclusa.',
    },
    organisation: {
      preview: 'La tua struttura ha Organisation',
      perks: (club: string, limit: number) =>
        `${club} ha ora Organisation: fino a ${limit} atleti, allenatori illimitati, e i tuoi allenatori seguono i tuoi atleti senza che conti nel loro limite.`,
      contribution: (price: string, monthly: boolean) =>
        `Il piano: ${price} IVA esclusa ${monthly ? 'al mese' : 'all’anno'}.`,
    },
    club: {
      preview: 'Il tuo club ha il piano Club',
      perks: (club: string, limit: number) =>
        `${club} ha ora il piano Club: fino a ${limit} atleti, tutti gli allenatori che vuoi e gli strumenti coach per tutto lo staff.`,
      contribution: (price: string) =>
        `Il piano: ${price} all’anno, rinnovato ogni anno.`,
      description:
        'La fattura è intestata al club. Puoi ritrovarla, cambiare metodo di pagamento o disdire in qualsiasi momento dalla pagina del club.',
      buttonLabel: 'Vedi il piano del club',
    },
    /** A plan that starts with days without a charge */
    firstCharge: (price: string, yearly: boolean, date: string) =>
      `Nulla viene addebitato prima del ${date}: ${price} ${yearly ? "all'anno" : 'al mese'} da quel giorno. Fino ad allora, annulli con un clic dall'app.`,
    contribution: (price: string, yearly: boolean) =>
      `Il tuo sostegno: ${price} ${yearly ? 'all’anno' : 'al mese'}.`,
    description:
      'Il tuo sostegno finanzia lo sviluppo di un progetto aperto e indipendente. Puoi gestire la fatturazione o disdire in qualsiasi momento.',
    once: {
      contribution: (price: string, date: string) =>
        `Il tuo sostegno: ${price}, una sola volta. Sei Supporter fino al ${date}: nulla si rinnova da solo, e non c'è nulla da disdire.`,
      description:
        "Il tuo sostegno finanzia lo sviluppo di un progetto aperto e indipendente. La tua fattura è nell'app.",
      buttonLabel: 'Vedi il mio sostegno',
    },
    buttonLabel: 'Gestisci il mio abbonamento',
    helpNote:
      'Hai domande? Rispondi a questa email e ti risponderemo il prima possibile.',
  },
  PT_BR: {
    title: 'Agradecemos por apoiar o OpenAthlete',
    preview: 'Agora você é Supporter',
    greeting: (name?: string) =>
      name
        ? `Olá, ${name}. Agradecemos por apoiar o OpenAthlete.`
        : 'Agradecemos por apoiar o OpenAthlete.',
    perks:
      'Como Supporter, a IA está incluída toda semana, para um uso razoável, sem precisar de uma chave própria, com todas as vantagens Supporter.',
    coach: {
      preview: 'Agora você tem o plano Coach',
      perks: (limit: number) =>
        `Com o plano Coach, você pode treinar até ${limit} atletas com as ferramentas de treinador, e tem todas as vantagens Supporter, IA incluída.`,
    },
    coachPro: {
      preview: 'Agora você tem o plano Coach Pro',
      perks:
        'Com o plano Coach Pro, você pode treinar quantos atletas quiser com as ferramentas de treinador, e tem todas as vantagens Supporter, IA incluída.',
    },
    organisation: {
      preview: 'Sua estrutura tem o Organisation',
      perks: (club: string, limit: number) =>
        `${club} agora tem o Organisation: até ${limit} atletas, treinadores ilimitados, e seus treinadores acompanham seus atletas sem contar no limite deles.`,
      contribution: (price: string, monthly: boolean) =>
        `O plano: ${price} sem impostos ${monthly ? 'por mês' : 'por ano'}.`,
    },
    club: {
      preview: 'Seu clube tem o plano Club',
      perks: (club: string, limit: number) =>
        `${club} agora tem o plano Club: até ${limit} atletas, quantos treinadores você quiser e as ferramentas de coach para toda a equipe técnica.`,
      contribution: (price: string) =>
        `O plano: ${price} por ano, renovado a cada ano.`,
      description:
        'A fatura sai em nome do clube. Você pode encontrá-la, trocar a forma de pagamento ou cancelar a qualquer momento na página do clube.',
      buttonLabel: 'Ver o plano do clube',
    },
    /** A plan that starts with days without a charge */
    firstCharge: (price: string, yearly: boolean, date: string) =>
      `Nada é cobrado antes de ${date}: ${price} ${yearly ? 'por ano' : 'por mês'} a partir desse dia. Até lá, você cancela com um clique pelo app.`,
    contribution: (price: string, yearly: boolean) =>
      `Seu apoio: ${price} ${yearly ? 'por ano' : 'por mês'}.`,
    description:
      'Seu apoio financia o desenvolvimento de um projeto aberto e independente. Você pode gerenciar a cobrança ou cancelar a qualquer momento.',
    once: {
      contribution: (price: string, date: string) =>
        `Seu apoio: ${price}, uma única vez. Você é Supporter até ${date}: nada se renova sozinho, e não há nada para cancelar.`,
      description:
        'Seu apoio financia o desenvolvimento de um projeto aberto e independente. Sua fatura está no aplicativo.',
      buttonLabel: 'Ver meu apoio',
    },
    buttonLabel: 'Gerenciar assinatura',
    helpNote:
      'Tem dúvidas? Responda a este e-mail e entraremos em contato em breve.',
  },
  DE: {
    title: 'Danke, dass du OpenAthlete unterstützt',
    preview: 'Du bist jetzt Supporter',
    greeting: (name?: string) =>
      name
        ? `Hallo ${name}, danke, dass du OpenAthlete unterstützt.`
        : 'Danke, dass du OpenAthlete unterstützt.',
    perks:
      'Als Supporter ist KI jede Woche im Rahmen einer angemessenen Nutzung inklusive, ganz ohne eigenen Schlüssel, dazu alle Supporter-Vorteile.',
    coach: {
      preview: 'Du hast jetzt den Coach-Tarif',
      perks: (limit: number) =>
        `Mit dem Coach-Tarif kannst du bis zu ${limit} Athleten mit den Coach-Werkzeugen betreuen und hast alle Supporter-Vorteile, KI inklusive.`,
    },
    coachPro: {
      preview: 'Du hast jetzt den Coach-Pro-Tarif',
      perks:
        'Mit dem Coach-Pro-Tarif kannst du so viele Athleten betreuen, wie du möchtest, mit den Coach-Werkzeugen, und hast alle Supporter-Vorteile, KI inklusive.',
    },
    organisation: {
      preview: 'Deine Struktur hat Organisation',
      perks: (club: string, limit: number) =>
        `${club} hat jetzt Organisation: bis zu ${limit} Athleten, unbegrenzt viele Trainer, und deine Trainer betreuen deine Athleten, ohne dass es in ihr eigenes Limit zählt.`,
      contribution: (price: string, monthly: boolean) =>
        `Der Plan: ${price} zzgl. MwSt. ${monthly ? 'pro Monat' : 'pro Jahr'}.`,
    },
    club: {
      preview: 'Dein Verein hat den Club-Tarif',
      perks: (club: string, limit: number) =>
        `${club} hat jetzt den Club-Tarif: bis zu ${limit} Athleten, beliebig viele Trainer und die Coach-Tools für das ganze Trainerteam.`,
      contribution: (price: string) =>
        `Der Tarif: ${price} pro Jahr, jährlich verlängert.`,
      description:
        'Die Rechnung lautet auf den Verein. Du findest sie auf der Vereinsseite, wo du auch die Zahlungsart ändern oder jederzeit kündigen kannst.',
      buttonLabel: 'Club-Tarif ansehen',
    },
    /** A plan that starts with days without a charge */
    firstCharge: (price: string, yearly: boolean, date: string) =>
      `Vor dem ${date} wird nichts abgebucht: ${price} ${yearly ? 'im Jahr' : 'im Monat'} ab diesem Tag. Bis dahin kündigst du mit einem Klick in der App.`,
    contribution: (price: string, yearly: boolean) =>
      `Deine Unterstützung: ${price} ${yearly ? 'pro Jahr' : 'pro Monat'}.`,
    description:
      'Deine Unterstützung finanziert ein offenes und unabhängiges Projekt. Du kannst die Abrechnung jederzeit verwalten oder kündigen.',
    once: {
      contribution: (price: string, date: string) =>
        `Deine Unterstützung: ${price}, einmalig. Du bist Supporter bis zum ${date}: Nichts verlängert sich von selbst, und es gibt nichts zu kündigen.`,
      description:
        'Deine Unterstützung finanziert ein offenes und unabhängiges Projekt. Deine Rechnung findest du in der App.',
      buttonLabel: 'Meine Unterstützung ansehen',
    },
    buttonLabel: 'Abo verwalten',
    helpNote:
      'Fragen? Antworte auf diese E-Mail, wir melden uns schnell bei dir.',
  },
  PL: {
    title: 'Dziękujemy, że wspierasz OpenAthlete',
    preview: 'Jesteś teraz Supporterem',
    greeting: (name?: string) =>
      name
        ? `Cześć ${name}, dziękujemy, że wspierasz OpenAthlete.`
        : 'Dziękujemy, że wspierasz OpenAthlete.',
    perks:
      'Jako Supporter masz AI wliczone co tydzień, w rozsądnym zakresie, bez własnego klucza, oraz wszystkie korzyści Supportera.',
    coach: {
      preview: 'Masz teraz plan Coach',
      perks: (limit: number) =>
        `Z planem Coach możesz prowadzić do ${limit} zawodników z narzędziami trenera i masz wszystkie korzyści Supportera, w tym AI.`,
    },
    coachPro: {
      preview: 'Masz teraz plan Coach Pro',
      perks:
        'Z planem Coach Pro możesz prowadzić dowolną liczbę zawodników z narzędziami trenera i masz wszystkie korzyści Supportera, w tym AI.',
    },
    organisation: {
      preview: 'Twoja struktura ma Organisation',
      perks: (club: string, limit: number) =>
        `${club} ma teraz Organisation: do ${limit} sportowców, bez limitu trenerów, a twoi trenerzy prowadzą twoich sportowców bez wliczania do własnego limitu.`,
      contribution: (price: string, monthly: boolean) =>
        `Plan: ${price} netto ${monthly ? 'miesięcznie' : 'rocznie'}.`,
    },
    club: {
      preview: 'Twój klub ma plan Club',
      perks: (club: string, limit: number) =>
        `${club} ma teraz plan Club: do ${limit} zawodników, dowolna liczba trenerów i narzędzia trenera dla całego sztabu.`,
      contribution: (price: string) =>
        `Plan: ${price} rocznie, odnawiany co roku.`,
      description:
        'Faktura jest wystawiona na klub. Znajdziesz ją na stronie klubu, gdzie możesz też zmienić metodę płatności lub anulować w dowolnym momencie.',
      buttonLabel: 'Zobacz plan klubu',
    },
    /** A plan that starts with days without a charge */
    firstCharge: (price: string, yearly: boolean, date: string) =>
      `Nic nie zostanie pobrane przed ${date}: ${price} ${yearly ? 'rocznie' : 'miesięcznie'} od tego dnia. Do tego czasu rezygnujesz jednym kliknięciem w aplikacji.`,
    contribution: (price: string, yearly: boolean) =>
      `Twoje wsparcie: ${price} ${yearly ? 'rocznie' : 'miesięcznie'}.`,
    description:
      'Twoje wsparcie finansuje otwarty i niezależny projekt. W każdej chwili możesz zarządzać płatnościami lub zrezygnować.',
    once: {
      contribution: (price: string, date: string) =>
        `Twoje wsparcie: ${price}, jednorazowo. Jesteś Supporterem do ${date}: nic nie odnawia się samo i nie ma czego anulować.`,
      description:
        'Twoje wsparcie finansuje otwarty i niezależny projekt. Fakturę znajdziesz w aplikacji.',
      buttonLabel: 'Zobacz moje wsparcie',
    },
    buttonLabel: 'Zarządzaj subskrypcją',
    helpNote:
      'Masz pytania? Odpowiedz na tego e-maila, a szybko się odezwiemy.',
  },
  NL: {
    title: 'Bedankt dat je OpenAthlete steunt',
    preview: 'Je bent nu Supporter',
    greeting: (name?: string) =>
      name
        ? `Hoi ${name}, bedankt dat je OpenAthlete steunt.`
        : 'Bedankt dat je OpenAthlete steunt.',
    perks:
      'Als Supporter is AI elke week inbegrepen, bij redelijk gebruik, zonder eigen sleutel, met alle Supporter-voordelen.',
    coach: {
      preview: 'Je hebt nu het Coach-abonnement',
      perks: (limit: number) =>
        `Met het Coach-abonnement coach je tot ${limit} atleten met de coachtools, en heb je alle Supporter-voordelen, AI inbegrepen.`,
    },
    coachPro: {
      preview: 'Je hebt nu het Coach Pro-abonnement',
      perks:
        'Met het Coach Pro-abonnement coach je zoveel atleten als je wilt met de coachtools, en heb je alle Supporter-voordelen, AI inbegrepen.',
    },
    organisation: {
      preview: 'Je structuur heeft Organisation',
      perks: (club: string, limit: number) =>
        `${club} heeft nu Organisation: tot ${limit} atleten, onbeperkt trainers, en je trainers volgen je atleten zonder dat het meetelt in hun eigen limiet.`,
      contribution: (price: string, monthly: boolean) =>
        `Het plan: ${price} excl. btw ${monthly ? 'per maand' : 'per jaar'}.`,
    },
    club: {
      preview: 'Je club heeft het Club-abonnement',
      perks: (club: string, limit: number) =>
        `${club} heeft nu het Club-abonnement: tot ${limit} atleten, zoveel trainers als je wilt en de coachtools voor de hele staf.`,
      contribution: (price: string) =>
        `Het abonnement: ${price} per jaar, elk jaar verlengd.`,
      description:
        'De factuur staat op naam van de club. Je vindt haar op de clubpagina, waar je ook de betaalmethode wijzigt of op elk moment opzegt.',
      buttonLabel: 'Clubabonnement bekijken',
    },
    /** A plan that starts with days without a charge */
    firstCharge: (price: string, yearly: boolean, date: string) =>
      `Er wordt niets afgeschreven vóór ${date}: ${price} ${yearly ? 'per jaar' : 'per maand'} vanaf die dag. Tot dan zeg je op met één klik in de app.`,
    contribution: (price: string, yearly: boolean) =>
      `Je steun: ${price} ${yearly ? 'per jaar' : 'per maand'}.`,
    description:
      'Met je steun financier je een open en onafhankelijk project. Je kunt je betaling op elk moment beheren of opzeggen.',
    once: {
      contribution: (price: string, date: string) =>
        `Je steun: ${price}, eenmalig. Je bent Supporter tot ${date}: niets wordt vanzelf verlengd, en er valt niets op te zeggen.`,
      description:
        'Met je steun financier je een open en onafhankelijk project. Je factuur staat in de app.',
      buttonLabel: 'Mijn steun bekijken',
    },
    buttonLabel: 'Abonnement beheren',
    helpNote:
      'Vragen? Beantwoord deze e-mail en we nemen snel contact met je op.',
  },
} as const;

const LOCALES: Record<EmailLanguage, string> = {
  ES: 'es',
  FR: 'fr',
  EN: 'en',
  IT: 'it',
  PT_BR: 'pt-BR',
  DE: 'de',
  PL: 'pl',
  NL: 'nl',
};

export function buildSubscriptionConfirmationEmail({
  name,
  subscription_settings_url,
  amount_cents,
  interval,
  ends_at,
  first_charge_at,
  offer,
  athlete_limit,
  club_name,
  currency = 'eur',
  language = Language.FR,
}: {
  name?: string;
  subscription_settings_url: string;
  /** Price of the tier, in euro cents */
  amount_cents?: number;
  interval?: 'month' | 'year' | 'once';
  /** A one-time payment: the day its months end, as an ISO date */
  ends_at?: string;
  /** A plan that starts with days without a charge: the first one, ISO */
  first_charge_at?: string;
  /** What was bought: Supporter when absent */
  offer?: 'SUPPORTER' | 'COACH' | 'COACH_PRO' | 'CLUB' | 'ORGANISATION';
  /** ISO currency of amount_cents, lowercase; euros when absent */
  currency?: string;
  /** Athletes the Coach plan covers, or the Club plan */
  athlete_limit?: number;
  /** The club a Club plan was paid for */
  club_name?: string;
  language?: EmailLanguage;
}) {
  const t = translations[language];
  const price =
    amount_cents !== undefined
      ? new Intl.NumberFormat(LOCALES[language], {
          style: 'currency',
          currency: currency.toUpperCase(),
          minimumFractionDigits: amount_cents % 100 ? 2 : 0,
        }).format(amount_cents / 100)
      : null;
  const title = t.title;
  const plan =
    offer === 'COACH_PRO'
      ? { preview: t.coachPro.preview, perks: t.coachPro.perks }
      : offer === 'COACH' && athlete_limit !== undefined
        ? { preview: t.coach.preview, perks: t.coach.perks(athlete_limit) }
        : { preview: t.preview, perks: t.perks };
  const preview = plan.preview;
  // A one-time payment renews nothing: no billing to manage, an end date
  const once = interval === 'once' && ends_at ? new Date(ends_at) : null;

  // An Organisation: prices before VAT, by month or year
  if (offer === 'ORGANISATION' && club_name && athlete_limit !== undefined) {
    return renderEmail({
      language,
      title,
      preview: t.organisation.preview,
      blocks: [
        heading(title),
        paragraph(t.greeting(name)),
        paragraph(t.organisation.perks(club_name, athlete_limit)),
        ...(price
          ? [
              paragraph(
                t.organisation.contribution(price, interval === 'month'),
              ),
            ]
          : []),
        paragraph(t.club.description),
        button({ href: subscription_settings_url, label: t.club.buttonLabel }),
        note(t.helpNote),
      ],
    });
  }

  // Paid by a club for itself: its own words, and nothing about Supporter
  if (offer === 'CLUB' && club_name && athlete_limit !== undefined) {
    return renderEmail({
      language,
      title,
      preview: t.club.preview,
      blocks: [
        heading(title),
        paragraph(t.greeting(name)),
        paragraph(t.club.perks(club_name, athlete_limit)),
        ...(price ? [paragraph(t.club.contribution(price))] : []),
        paragraph(t.club.description),
        button({ href: subscription_settings_url, label: t.club.buttonLabel }),
        note(t.helpNote),
      ],
    });
  }

  const blocks = [
    heading(title),
    paragraph(t.greeting(name)),
    paragraph(plan.perks),
    ...(price && once
      ? [paragraph(t.once.contribution(price, formatFullDay(language, once)))]
      : price && interval && interval !== 'once'
        ? [
            paragraph(
              first_charge_at
                ? t.firstCharge(
                    price,
                    interval === 'year',
                    formatFullDay(language, new Date(first_charge_at)),
                  )
                : t.contribution(price, interval === 'year'),
            ),
          ]
        : []),
    paragraph(once ? t.once.description : t.description),
    button({
      href: subscription_settings_url,
      label: once ? t.once.buttonLabel : t.buttonLabel,
    }),
    note(t.helpNote),
  ];

  return renderEmail({ language, title, preview, blocks });
}
