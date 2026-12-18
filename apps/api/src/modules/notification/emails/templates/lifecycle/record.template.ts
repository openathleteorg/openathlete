import type { EmailLanguage } from '@openathlete/shared';

import { button, heading, note, paragraph, signature } from '../../core/blocks';
import { renderEmail } from '../../core/layout';
import { LifecycleEmail, LifecycleEmailProps, greeting } from './common';
import {
  WeeklyRecord,
  recordTexts,
  recordWords,
} from './weekly-recap.template';

interface Texts {
  title: string;
  /** Which session set it */
  intro: string;
  previous: (value: string) => string;
  /** Under the email: why it came, and the setting that stops it */
  reason: string;
}

// Says "tu", as the Monday email does: the same reader, the same figures
const translations: Record<EmailLanguage, Texts> = {
  FR: {
    title: 'Nouveau record',
    intro: 'Pendant ta séance, tu as battu un de tes records.',
    previous: (v) => `Ton record précédent : ${v}.`,
    reason:
      'Tu reçois cet email quand une séance bat un de tes records, une fois par semaine au plus. Il va avec ton bilan du mois.',
  },
  EN: {
    title: 'New record',
    intro: 'During your session, you beat one of your records.',
    previous: (v) => `Your previous record: ${v}.`,
    reason:
      'You get this email when a session beats one of your records, once a week at most. It goes with your monthly recap.',
  },
  IT: {
    title: 'Nuovo record',
    intro: 'Durante la tua sessione hai battuto uno dei tuoi record.',
    previous: (v) => `Il tuo record precedente: ${v}.`,
    reason:
      'Ricevi questa email quando una sessione batte uno dei tuoi record, al massimo una volta a settimana. Va insieme al riepilogo mensile.',
  },
  ES: {
    title: 'Nuevo récord',
    intro: 'Durante tu sesión has batido uno de tus récords.',
    previous: (v) => `Tu récord anterior: ${v}.`,
    reason:
      'Recibes este correo cuando una sesión bate uno de tus récords, como mucho una vez por semana. Va con tu resumen mensual.',
  },
  PT_BR: {
    title: 'Novo recorde',
    intro: 'Durante o seu treino, você bateu um dos seus recordes.',
    previous: (v) => `Seu recorde anterior: ${v}.`,
    reason:
      'Você recebe este e-mail quando um treino bate um dos seus recordes, no máximo uma vez por semana. Ele vem junto com o resumo mensal.',
  },
  DE: {
    title: 'Neuer Rekord',
    intro: 'In deiner Einheit hast du einen deiner Rekorde gebrochen.',
    previous: (v) => `Dein bisheriger Rekord: ${v}.`,
    reason:
      'Du erhältst diese E-Mail, wenn eine Einheit einen deiner Rekorde bricht, höchstens einmal pro Woche. Sie gehört zu deinem Monatsrückblick.',
  },
  PL: {
    title: 'Nowy rekord',
    intro: 'Na tym treningu padł jeden z Twoich rekordów.',
    previous: (v) => `Twój poprzedni rekord: ${v}.`,
    reason:
      'Dostajesz tę wiadomość, gdy trening pobije jeden z Twoich rekordów, najwyżej raz w tygodniu. Należy do podsumowania miesiąca.',
  },
  NL: {
    title: 'Nieuw record',
    intro: 'Tijdens je training heb je een van je records verbroken.',
    previous: (v) => `Je vorige record: ${v}.`,
    reason:
      'Je ontvangt deze e-mail wanneer een training een van je records verbreekt, hooguit één keer per week. Hij hoort bij je maandoverzicht.',
  },
};

/** The record as a notification shows it: its name and value, then the sport and the old one */
export function recordPush(language: EmailLanguage, record: WeeklyRecord) {
  const texts = recordTexts(language, record);
  return {
    title: recordWords(language).recordSubject(texts.label, texts.value),
    // The sport: "1,5 km" alone could be a swim or a run
    body: `${recordWords(language).sport[record.family]}. ${translations[language].previous(texts.previous)}`,
  };
}

export interface RecordEmailProps extends LifecycleEmailProps {
  record: WeeklyRecord & { url: string };
  /** Where all records are */
  recordsUrl: string;
}

/**
 * To an athlete whose session just beat one of their records: the record,
 * the one it beat, and the session. Their own figures, nothing to sell.
 */
export function buildRecordEmail(props: RecordEmailProps): LifecycleEmail {
  const { language, record } = props;
  const t = translations[language];
  const words = recordWords(language);
  const texts = recordTexts(language, record);
  const subject = words.recordSubject(texts.label, texts.value);
  return {
    subject,
    ...renderEmail({
      language,
      title: subject,
      preview: t.previous(texts.previous),
      footer:
        props.footer.kind === 'list'
          ? { ...props.footer, reason: t.reason }
          : props.footer,
      blocks: [
        heading(t.title),
        paragraph(greeting(language, props.name)),
        paragraph(t.intro),
        paragraph({
          strong: `${words.sport[record.family]} · ${texts.label} – ${texts.value}`,
        }),
        paragraph(t.previous(texts.previous)),
        button({ href: record.url, label: words.seeActivity }),
        note({ href: props.recordsUrl, label: words.allRecords }),
        signature(props.signature),
      ],
    }),
  };
}
