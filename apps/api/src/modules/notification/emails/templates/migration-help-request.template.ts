import {
  CoachCurrentTool,
  EmailLanguage,
  EmailPropsFromId,
} from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';

import { facts, heading, note, paragraph } from '../core/blocks';
import { renderEmail } from '../core/layout';

export const BRANDS: Partial<Record<CoachCurrentTool, string>> = {
  TRAININGPEAKS: 'TrainingPeaks',
  NOLIO: 'Nolio',
  FINAL_SURGE: 'Final Surge',
  INTERVALS_ICU: 'intervals.icu',
};

interface Translation {
  title: string;
  intro: (name: string) => string;
  reply: (name: string) => string;
  labels: Record<'email' | 'tool' | 'athletes' | 'export', string>;
  tools: Record<'SPREADSHEET' | 'OTHER', string>;
  yes: string;
  no: string;
  note: string;
}

const translations: Record<EmailLanguage, Translation> = {
  ES: {
    title: 'Un entrenador quiere ayuda para traer a su equipo',
    intro: (name) =>
      `${name} quiere pasar a su equipo a OpenAthlete con vuestra ayuda.`,
    reply: (name) =>
      `Responde a este correo para escribir a ${name} y pedirle su exportación.`,
    labels: {
      email: 'Correo electrónico',
      tool: 'Herramienta actual',
      athletes: 'Atletas',
      export: 'Exportación disponible',
    },
    tools: { SPREADSHEET: 'Hoja de cálculo o mensajería', OTHER: 'Otra' },
    yes: 'Sí',
    no: 'No',
    note: 'Enviado desde el onboarding de entrenadores de la app.',
  },
  FR: {
    title: 'Un coach veut de l’aide pour migrer son effectif',
    intro: (name) =>
      `${name} veut passer son effectif sur OpenAthlete avec votre aide.`,
    reply: (name) =>
      `Répondez à cet email pour écrire à ${name} et lui demander son export.`,
    labels: {
      email: 'Email',
      tool: 'Outil actuel',
      athletes: 'Athlètes',
      export: 'Export disponible',
    },
    tools: { SPREADSHEET: 'Tableur ou messagerie', OTHER: 'Autre' },
    yes: 'Oui',
    no: 'Non',
    note: 'Envoyé depuis l’inscription des coachs dans l’app.',
  },
  EN: {
    title: 'A coach wants help moving their team over',
    intro: (name) =>
      `${name} wants to move their team to OpenAthlete with your help.`,
    reply: (name) =>
      `Reply to this email to write to ${name} and ask for their export.`,
    labels: {
      email: 'Email',
      tool: 'Current tool',
      athletes: 'Athletes',
      export: 'Export available',
    },
    tools: { SPREADSHEET: 'Spreadsheet or messaging', OTHER: 'Other' },
    yes: 'Yes',
    no: 'No',
    note: 'Sent from the coach onboarding of the app.',
  },
  IT: {
    title: 'Un coach vuole aiuto per trasferire la sua squadra',
    intro: (name) =>
      `${name} vuole portare la sua squadra su OpenAthlete con il vostro aiuto.`,
    reply: (name) =>
      `Rispondi a questa email per scrivere a ${name} e chiedere la sua esportazione.`,
    labels: {
      email: 'Email',
      tool: 'Strumento attuale',
      athletes: 'Atleti',
      export: 'Esportazione disponibile',
    },
    tools: { SPREADSHEET: 'Foglio di calcolo o messaggistica', OTHER: 'Altro' },
    yes: 'Sì',
    no: 'No',
    note: 'Inviato dall’iscrizione dei coach nell’app.',
  },
  PT_BR: {
    title: 'Um treinador quer ajuda para migrar sua equipe',
    intro: (name) =>
      `${name} quer levar a equipe para o OpenAthlete com a ajuda de vocês.`,
    reply: (name) =>
      `Responda a este e-mail para escrever para ${name} e pedir a exportação.`,
    labels: {
      email: 'E-mail',
      tool: 'Ferramenta atual',
      athletes: 'Atletas',
      export: 'Exportação disponível',
    },
    tools: { SPREADSHEET: 'Planilha ou mensagens', OTHER: 'Outra' },
    yes: 'Sim',
    no: 'Não',
    note: 'Enviado pelo cadastro de treinadores do app.',
  },
  DE: {
    title: 'Ein Coach möchte Hilfe beim Umzug seines Teams',
    intro: (name) =>
      `${name} möchte sein Team mit eurer Hilfe zu OpenAthlete bringen.`,
    reply: (name) =>
      `Antworte auf diese E-Mail, um ${name} zu schreiben und nach dem Export zu fragen.`,
    labels: {
      email: 'E-Mail',
      tool: 'Aktuelles Tool',
      athletes: 'Athleten',
      export: 'Export vorhanden',
    },
    tools: { SPREADSHEET: 'Tabelle oder Messenger', OTHER: 'Anderes' },
    yes: 'Ja',
    no: 'Nein',
    note: 'Gesendet aus der Coach-Registrierung der App.',
  },
  PL: {
    title: 'Trener prosi o pomoc w przeniesieniu zespołu',
    intro: (name) =>
      `${name} chce przenieść swój zespół do OpenAthlete z waszą pomocą.`,
    reply: (name) =>
      `Odpowiedz na tego e-maila, aby napisać do: ${name} i poprosić o eksport.`,
    labels: {
      email: 'E-mail',
      tool: 'Obecne narzędzie',
      athletes: 'Sportowcy',
      export: 'Eksport dostępny',
    },
    tools: { SPREADSHEET: 'Arkusz lub komunikator', OTHER: 'Inne' },
    yes: 'Tak',
    no: 'Nie',
    note: 'Wysłane z rejestracji trenerów w aplikacji.',
  },
  NL: {
    title: 'Een coach wil hulp bij het overzetten van zijn team',
    intro: (name) =>
      `${name} wil zijn team met jullie hulp naar OpenAthlete overzetten.`,
    reply: (name) =>
      `Beantwoord deze e-mail om ${name} te schrijven en om de export te vragen.`,
    labels: {
      email: 'E-mail',
      tool: 'Huidige tool',
      athletes: 'Atleten',
      export: 'Export beschikbaar',
    },
    tools: { SPREADSHEET: 'Spreadsheet of berichten', OTHER: 'Andere' },
    yes: 'Ja',
    no: 'Nee',
    note: 'Verzonden vanuit de coachregistratie van de app.',
  },
};

/**
 * To the instance's team, in their language. Answering it reaches the
 * coach (the send sets their email as Reply-To).
 */
export function buildMigrationHelpRequestEmail({
  firstName,
  email,
  tool,
  athleteCount,
  hasExport,
  language = Language.FR,
}: EmailPropsFromId<'migration-help-request'> & { language?: EmailLanguage }) {
  const t = translations[language];
  const toolLabel = BRANDS[tool] ?? t.tools[tool as keyof Translation['tools']];
  return renderEmail({
    language,
    title: t.title,
    preview: t.title,
    blocks: [
      heading(t.title),
      paragraph(t.intro(firstName)),
      facts([
        { label: t.labels.email, value: email },
        { label: t.labels.tool, value: toolLabel },
        { label: t.labels.athletes, value: String(athleteCount) },
        { label: t.labels.export, value: hasExport ? t.yes : t.no },
      ]),
      paragraph(t.reply(firstName)),
      note(t.note),
    ],
  });
}
