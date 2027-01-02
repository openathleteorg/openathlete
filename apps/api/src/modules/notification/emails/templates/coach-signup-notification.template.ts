import {
  AcquisitionSource,
  EmailLanguage,
  EmailPropsFromId,
} from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';

import { facts, heading, note, paragraph } from '../core/blocks';
import { renderEmail } from '../core/layout';
import { BRANDS } from './migration-help-request.template';

type TeamSize = EmailPropsFromId<'coach-signup-notification'>['teamSize'];

const SOURCE_BRANDS: Partial<Record<AcquisitionSource, string>> = {
  REDDIT: 'Reddit',
  GOOGLE: 'Google',
  DISCORD: 'Discord',
  YOUTUBE: 'YouTube',
  INSTAGRAM: 'Instagram',
};

interface Translation {
  title: string;
  intro: (name: string) => string;
  reply: (name: string) => string;
  labels: Record<'email' | 'team' | 'tool' | 'source' | 'timeZone', string>;
  teamSizes: Record<TeamSize, string>;
  tools: Record<'SPREADSHEET' | 'OTHER', string>;
  sources: Record<'AI_ASSISTANT' | 'COACH_OR_FRIEND' | 'OTHER', string>;
  note: string;
}

const translations: Record<EmailLanguage, Translation> = {
  ES: {
    title: 'Un entrenador con equipo se ha registrado',
    intro: (name) => `${name} acaba de terminar su registro como entrenador.`,
    reply: (name) => `Responde a este correo para escribir a ${name}.`,
    labels: {
      email: 'Correo electrónico',
      team: 'Equipo',
      tool: 'Herramienta actual',
      source: 'Nos conoció por',
      timeZone: 'Zona horaria',
    },
    teamSizes: {
      FROM_1_TO_5: '1 a 5 atletas',
      FROM_6_TO_20: '6 a 20 atletas',
      OVER_20: 'Más de 20 atletas',
    },
    tools: { SPREADSHEET: 'Hoja de cálculo o mensajería', OTHER: 'Otra' },
    sources: {
      AI_ASSISTANT: 'Un asistente de IA',
      COACH_OR_FRIEND: 'Un entrenador o un amigo',
      OTHER: 'Otro',
    },
    note: 'Se envía con cada entrenador que declara más de 5 atletas.',
  },
  FR: {
    title: 'Un coach avec un effectif vient de s’inscrire',
    intro: (name) => `${name} vient de terminer son inscription de coach.`,
    reply: (name) => `Répondez à cet email pour écrire à ${name}.`,
    labels: {
      email: 'Email',
      team: 'Effectif',
      tool: 'Outil actuel',
      source: 'Nous a connus par',
      timeZone: 'Fuseau horaire',
    },
    teamSizes: {
      FROM_1_TO_5: '1 à 5 athlètes',
      FROM_6_TO_20: '6 à 20 athlètes',
      OVER_20: 'Plus de 20 athlètes',
    },
    tools: { SPREADSHEET: 'Tableur ou messagerie', OTHER: 'Autre' },
    sources: {
      AI_ASSISTANT: 'Un assistant IA',
      COACH_OR_FRIEND: 'Un coach ou un ami',
      OTHER: 'Autre',
    },
    note: 'Envoyé pour chaque coach qui déclare plus de 5 athlètes.',
  },
  EN: {
    title: 'A coach with a team just signed up',
    intro: (name) => `${name} just finished signing up as a coach.`,
    reply: (name) => `Reply to this email to write to ${name}.`,
    labels: {
      email: 'Email',
      team: 'Team',
      tool: 'Current tool',
      source: 'Heard of us through',
      timeZone: 'Time zone',
    },
    teamSizes: {
      FROM_1_TO_5: '1 to 5 athletes',
      FROM_6_TO_20: '6 to 20 athletes',
      OVER_20: 'Over 20 athletes',
    },
    tools: { SPREADSHEET: 'Spreadsheet or messaging', OTHER: 'Other' },
    sources: {
      AI_ASSISTANT: 'An AI assistant',
      COACH_OR_FRIEND: 'A coach or a friend',
      OTHER: 'Other',
    },
    note: 'Sent for every coach who declares more than 5 athletes.',
  },
  IT: {
    title: 'Un coach con una squadra si è appena iscritto',
    intro: (name) => `${name} ha appena completato l’iscrizione come coach.`,
    reply: (name) => `Rispondi a questa email per scrivere a ${name}.`,
    labels: {
      email: 'Email',
      team: 'Squadra',
      tool: 'Strumento attuale',
      source: 'Ci ha conosciuti tramite',
      timeZone: 'Fuso orario',
    },
    teamSizes: {
      FROM_1_TO_5: 'Da 1 a 5 atleti',
      FROM_6_TO_20: 'Da 6 a 20 atleti',
      OVER_20: 'Più di 20 atleti',
    },
    tools: { SPREADSHEET: 'Foglio di calcolo o messaggistica', OTHER: 'Altro' },
    sources: {
      AI_ASSISTANT: 'Un assistente IA',
      COACH_OR_FRIEND: 'Un coach o un amico',
      OTHER: 'Altro',
    },
    note: 'Inviato per ogni coach che dichiara più di 5 atleti.',
  },
  PT_BR: {
    title: 'Um treinador com equipe acabou de se cadastrar',
    intro: (name) => `${name} acabou de concluir o cadastro como treinador.`,
    reply: (name) => `Responda a este e-mail para escrever para ${name}.`,
    labels: {
      email: 'E-mail',
      team: 'Equipe',
      tool: 'Ferramenta atual',
      source: 'Conheceu a gente por',
      timeZone: 'Fuso horário',
    },
    teamSizes: {
      FROM_1_TO_5: '1 a 5 atletas',
      FROM_6_TO_20: '6 a 20 atletas',
      OVER_20: 'Mais de 20 atletas',
    },
    tools: { SPREADSHEET: 'Planilha ou mensagens', OTHER: 'Outra' },
    sources: {
      AI_ASSISTANT: 'Um assistente de IA',
      COACH_OR_FRIEND: 'Um treinador ou um amigo',
      OTHER: 'Outro',
    },
    note: 'Enviado para cada treinador que informa mais de 5 atletas.',
  },
  DE: {
    title: 'Ein Coach mit Team hat sich gerade registriert',
    intro: (name) => `${name} hat gerade die Registrierung als Coach beendet.`,
    reply: (name) => `Antworte auf diese E-Mail, um ${name} zu schreiben.`,
    labels: {
      email: 'E-Mail',
      team: 'Team',
      tool: 'Aktuelles Tool',
      source: 'Kennt uns über',
      timeZone: 'Zeitzone',
    },
    teamSizes: {
      FROM_1_TO_5: '1 bis 5 Athleten',
      FROM_6_TO_20: '6 bis 20 Athleten',
      OVER_20: 'Über 20 Athleten',
    },
    tools: { SPREADSHEET: 'Tabelle oder Messenger', OTHER: 'Anderes' },
    sources: {
      AI_ASSISTANT: 'Einen KI-Assistenten',
      COACH_OR_FRIEND: 'Einen Coach oder Freund',
      OTHER: 'Anderes',
    },
    note: 'Wird für jeden Coach gesendet, der mehr als 5 Athleten angibt.',
  },
  PL: {
    title: 'Trener z zespołem właśnie się zarejestrował',
    intro: (name) => `${name} właśnie zakończył rejestrację jako trener.`,
    reply: (name) => `Odpowiedz na tego e-maila, aby napisać do: ${name}.`,
    labels: {
      email: 'E-mail',
      team: 'Zespół',
      tool: 'Obecne narzędzie',
      source: 'Dowiedział się o nas przez',
      timeZone: 'Strefa czasowa',
    },
    teamSizes: {
      FROM_1_TO_5: '1–5 sportowców',
      FROM_6_TO_20: '6–20 sportowców',
      OVER_20: 'Ponad 20 sportowców',
    },
    tools: { SPREADSHEET: 'Arkusz lub komunikator', OTHER: 'Inne' },
    sources: {
      AI_ASSISTANT: 'Asystenta AI',
      COACH_OR_FRIEND: 'Trenera lub znajomego',
      OTHER: 'Inne',
    },
    note: 'Wysyłane dla każdego trenera, który podaje ponad 5 sportowców.',
  },
  NL: {
    title: 'Een coach met een team heeft zich net aangemeld',
    intro: (name) => `${name} heeft net de aanmelding als coach afgerond.`,
    reply: (name) => `Beantwoord deze e-mail om ${name} te schrijven.`,
    labels: {
      email: 'E-mail',
      team: 'Team',
      tool: 'Huidige tool',
      source: 'Kent ons via',
      timeZone: 'Tijdzone',
    },
    teamSizes: {
      FROM_1_TO_5: '1 tot 5 atleten',
      FROM_6_TO_20: '6 tot 20 atleten',
      OVER_20: 'Meer dan 20 atleten',
    },
    tools: { SPREADSHEET: 'Spreadsheet of berichten', OTHER: 'Andere' },
    sources: {
      AI_ASSISTANT: 'Een AI-assistent',
      COACH_OR_FRIEND: 'Een coach of vriend',
      OTHER: 'Andere',
    },
    note: 'Verzonden voor elke coach die meer dan 5 atleten opgeeft.',
  },
};

/**
 * To the instance's team, so they can write to each coach who brings a team.
 * Answering it reaches the coach (the send sets their email as Reply-To).
 */
export function buildCoachSignupNotificationEmail({
  firstName,
  email,
  teamSize,
  tool,
  source,
  timeZone,
  language = Language.FR,
}: EmailPropsFromId<'coach-signup-notification'> & {
  language?: EmailLanguage;
}) {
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
        { label: t.labels.team, value: t.teamSizes[teamSize] },
        ...(tool
          ? [
              {
                label: t.labels.tool,
                value:
                  BRANDS[tool] ?? t.tools[tool as keyof Translation['tools']],
              },
            ]
          : []),
        ...(source
          ? [
              {
                label: t.labels.source,
                value:
                  SOURCE_BRANDS[source] ??
                  t.sources[source as keyof Translation['sources']],
              },
            ]
          : []),
        ...(timeZone ? [{ label: t.labels.timeZone, value: timeZone }] : []),
      ]),
      paragraph(t.reply(firstName)),
      note(t.note),
    ],
  });
}
