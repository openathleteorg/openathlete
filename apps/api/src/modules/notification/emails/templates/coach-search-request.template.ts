import {
  COACH_SEARCH_FORMATS,
  EmailLanguage,
  EmailPropsFromId,
} from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';
import { SPORT_LABELS } from 'src/common/constants/sport-labels.constant';

import { facts, heading, note, paragraph } from '../core/blocks';
import { formatEuroRange, formatLanguageName } from '../core/format';
import { renderEmail } from '../core/layout';

type Format = (typeof COACH_SEARCH_FORMATS)[number];

interface Translation {
  title: string;
  intro: (name: string) => string;
  reply: (name: string) => string;
  labels: Record<
    'email' | 'sport' | 'goal' | 'language' | 'format' | 'city' | 'budget',
    string
  >;
  formats: Record<Format, string>;
  budget: {
    perMonth: (amount: string) => string;
    under: (amount: string) => string;
    over: (amount: string) => string;
    unknown: string;
  };
  note: string;
}

const translations: Record<EmailLanguage, Translation> = {
  ES: {
    title: 'Un atleta busca entrenador',
    intro: (name) => `${name} busca entrenador y pide que le contacten.`,
    reply: (name) => `Responde a este correo para escribir a ${name}.`,
    labels: {
      email: 'Correo electrónico',
      sport: 'Deporte',
      goal: 'Objetivo',
      language: 'Idioma del entrenador',
      format: 'Modalidad',
      city: 'Ciudad',
      budget: 'Presupuesto',
    },
    formats: {
      REMOTE: 'A distancia',
      IN_PERSON: 'Presencial',
      EITHER: 'A distancia o presencial',
    },
    budget: {
      perMonth: (amount) => `${amount} / mes`,
      under: (amount) => `Menos de ${amount} / mes`,
      over: (amount) => `Más de ${amount} / mes`,
      unknown: 'Aún no lo sabe',
    },
    note: 'Enviado desde el formulario «Busco entrenador» de la app.',
  },
  FR: {
    title: 'Un athlète cherche un coach',
    intro: (name) => `${name} cherche un coach et demande à être contacté.`,
    reply: (name) => `Répondez à cet email pour écrire à ${name}.`,
    labels: {
      email: 'Email',
      sport: 'Sport',
      goal: 'Objectif',
      language: 'Langue du coach',
      format: 'Format',
      city: 'Ville',
      budget: 'Budget',
    },
    formats: {
      REMOTE: 'À distance',
      IN_PERSON: 'En présentiel',
      EITHER: 'À distance ou en présentiel',
    },
    budget: {
      perMonth: (amount) => `${amount} / mois`,
      under: (amount) => `Moins de ${amount} / mois`,
      over: (amount) => `Plus de ${amount} / mois`,
      unknown: 'Ne sait pas encore',
    },
    note: 'Envoyé depuis le formulaire « Je cherche un coach » de l’app.',
  },
  EN: {
    title: 'An athlete is looking for a coach',
    intro: (name) => `${name} is looking for a coach and asks to be contacted.`,
    reply: (name) => `Reply to this email to write to ${name}.`,
    labels: {
      email: 'Email',
      sport: 'Sport',
      goal: 'Goal',
      language: 'Coach’s language',
      format: 'Format',
      city: 'City',
      budget: 'Budget',
    },
    formats: {
      REMOTE: 'Remote',
      IN_PERSON: 'In person',
      EITHER: 'Remote or in person',
    },
    budget: {
      perMonth: (amount) => `${amount} / month`,
      under: (amount) => `Under ${amount} / month`,
      over: (amount) => `Over ${amount} / month`,
      unknown: 'Not sure yet',
    },
    note: 'Sent from the "I\'m looking for a coach" form of the app.',
  },
  IT: {
    title: 'Un atleta cerca un coach',
    intro: (name) => `${name} cerca un coach e chiede di essere contattato.`,
    reply: (name) => `Rispondi a questa email per scrivere a ${name}.`,
    labels: {
      email: 'Email',
      sport: 'Sport',
      goal: 'Obiettivo',
      language: 'Lingua del coach',
      format: 'Modalità',
      city: 'Città',
      budget: 'Budget',
    },
    formats: {
      REMOTE: 'A distanza',
      IN_PERSON: 'In presenza',
      EITHER: 'A distanza o in presenza',
    },
    budget: {
      perMonth: (amount) => `${amount} / mese`,
      under: (amount) => `Meno di ${amount} / mese`,
      over: (amount) => `Più di ${amount} / mese`,
      unknown: 'Non lo sa ancora',
    },
    note: 'Inviato dal modulo «Cerco un coach» dell’app.',
  },
  PT_BR: {
    title: 'Um atleta procura um treinador',
    intro: (name) => `${name} procura um treinador e pede para ser contatado.`,
    reply: (name) => `Responda a este e-mail para escrever para ${name}.`,
    labels: {
      email: 'E-mail',
      sport: 'Esporte',
      goal: 'Objetivo',
      language: 'Idioma do treinador',
      format: 'Formato',
      city: 'Cidade',
      budget: 'Orçamento',
    },
    formats: {
      REMOTE: 'A distância',
      IN_PERSON: 'Presencial',
      EITHER: 'A distância ou presencial',
    },
    budget: {
      perMonth: (amount) => `${amount} / mês`,
      under: (amount) => `Menos de ${amount} / mês`,
      over: (amount) => `Mais de ${amount} / mês`,
      unknown: 'Ainda não sabe',
    },
    note: 'Enviado pelo formulário "Procuro um treinador" do app.',
  },
  DE: {
    title: 'Ein Athlet sucht einen Coach',
    intro: (name) => `${name} sucht einen Coach und bittet um Kontaktaufnahme.`,
    reply: (name) => `Antworte auf diese E-Mail, um ${name} zu schreiben.`,
    labels: {
      email: 'E-Mail',
      sport: 'Sportart',
      goal: 'Ziel',
      language: 'Sprache des Coachs',
      format: 'Form',
      city: 'Stadt',
      budget: 'Budget',
    },
    formats: {
      REMOTE: 'Online',
      IN_PERSON: 'Vor Ort',
      EITHER: 'Online oder vor Ort',
    },
    budget: {
      perMonth: (amount) => `${amount} / Monat`,
      under: (amount) => `Unter ${amount} / Monat`,
      over: (amount) => `Über ${amount} / Monat`,
      unknown: 'Noch unklar',
    },
    note: 'Gesendet über das Formular „Ich suche einen Coach“ der App.',
  },
  PL: {
    title: 'Sportowiec szuka trenera',
    intro: (name) => `${name} szuka trenera i prosi o kontakt.`,
    reply: (name) => `Odpowiedz na tego e-maila, aby napisać do: ${name}.`,
    labels: {
      email: 'E-mail',
      sport: 'Sport',
      goal: 'Cel',
      language: 'Język trenera',
      format: 'Forma',
      city: 'Miasto',
      budget: 'Budżet',
    },
    formats: {
      REMOTE: 'Zdalnie',
      IN_PERSON: 'Na miejscu',
      EITHER: 'Zdalnie lub na miejscu',
    },
    budget: {
      perMonth: (amount) => `${amount} / miesiąc`,
      under: (amount) => `Poniżej ${amount} / miesiąc`,
      over: (amount) => `Powyżej ${amount} / miesiąc`,
      unknown: 'Jeszcze nie wie',
    },
    note: 'Wysłane z formularza „Szukam trenera” w aplikacji.',
  },
  NL: {
    title: 'Een atleet zoekt een coach',
    intro: (name) => `${name} zoekt een coach en vraagt om contact.`,
    reply: (name) => `Beantwoord deze e-mail om ${name} te schrijven.`,
    labels: {
      email: 'E-mail',
      sport: 'Sport',
      goal: 'Doel',
      language: 'Taal van de coach',
      format: 'Vorm',
      city: 'Stad',
      budget: 'Budget',
    },
    formats: {
      REMOTE: 'Op afstand',
      IN_PERSON: 'Ter plaatse',
      EITHER: 'Op afstand of ter plaatse',
    },
    budget: {
      perMonth: (amount) => `${amount} / maand`,
      under: (amount) => `Minder dan ${amount} / maand`,
      over: (amount) => `Meer dan ${amount} / maand`,
      unknown: 'Weet het nog niet',
    },
    note: 'Verzonden via het formulier "Ik zoek een coach" in de app.',
  },
};

function budgetLabel(
  language: EmailLanguage,
  budget: EmailPropsFromId<'coach-search-request'>['budget'],
) {
  const t = translations[language].budget;
  switch (budget) {
    case 'UNDER_50':
      return t.under(formatEuroRange(language, 50));
    case 'FROM_50_TO_100':
      return t.perMonth(formatEuroRange(language, 50, 100));
    case 'FROM_100_TO_200':
      return t.perMonth(formatEuroRange(language, 100, 200));
    case 'OVER_200':
      return t.over(formatEuroRange(language, 200));
    case 'UNKNOWN':
      return t.unknown;
  }
}

/**
 * To the instance's team, in their language. Answering it reaches the
 * athlete (the send sets their email as Reply-To).
 */
export function buildCoachSearchRequestEmail({
  firstName,
  city,
  email,
  sport,
  goal,
  coachLanguage,
  format,
  budget,
  language = Language.FR,
}: EmailPropsFromId<'coach-search-request'> & { language?: EmailLanguage }) {
  const t = translations[language];
  return renderEmail({
    language,
    title: t.title,
    preview: t.title,
    blocks: [
      heading(t.title),
      paragraph(t.intro(firstName)),
      facts([
        { label: t.labels.email, value: email },
        { label: t.labels.sport, value: SPORT_LABELS[language][sport] },
        { label: t.labels.goal, value: goal },
        {
          label: t.labels.language,
          value: formatLanguageName(language, coachLanguage),
        },
        { label: t.labels.format, value: t.formats[format] },
        ...(city ? [{ label: t.labels.city, value: city }] : []),
        { label: t.labels.budget, value: budgetLabel(language, budget) },
      ]),
      paragraph(t.reply(firstName)),
      note(t.note),
    ],
  });
}
