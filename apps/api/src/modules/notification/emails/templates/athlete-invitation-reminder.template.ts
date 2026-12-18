import { EmailLanguage } from '@openathlete/shared';

import { button, heading, note, paragraph } from '../core/blocks';
import { EmailFooter, renderEmail } from '../core/layout';

const translations = {
  FR: {
    title: 'Votre invitation vous attend',
    preview: (coachName: string) => `${coachName} vous attend sur OpenAthlete`,
    description: (coachName: string) =>
      `${coachName} vous a invité à rejoindre OpenAthlete en tant qu'athlète. Votre invitation est toujours ouverte : il reste à créer votre compte.`,
    buttonLabel: 'Créer mon compte',
    linkNote: (url: string) =>
      `Si le bouton ne fonctionne pas, copiez-collez ce lien dans votre navigateur : ${url}`,
    validNote: 'Ce lien est valable 7 jours.',
    lastNote: "C'est le dernier rappel pour cette invitation.",
  },
  EN: {
    title: 'Your invitation is waiting',
    preview: (coachName: string) =>
      `${coachName} is waiting for you on OpenAthlete`,
    description: (coachName: string) =>
      `${coachName} invited you to join OpenAthlete as an athlete. Your invitation is still open: all that is left is to create your account.`,
    buttonLabel: 'Create my account',
    linkNote: (url: string) =>
      `If the button doesn't work, copy and paste this link into your browser: ${url}`,
    validNote: 'This link is valid for 7 days.',
    lastNote: 'This is the last reminder for this invitation.',
  },
  IT: {
    title: 'Il tuo invito ti aspetta',
    preview: (coachName: string) => `${coachName} ti aspetta su OpenAthlete`,
    description: (coachName: string) =>
      `${coachName} ti ha invitato a unirti a OpenAthlete come atleta. Il tuo invito è ancora aperto: resta solo da creare il tuo account.`,
    buttonLabel: 'Crea il mio account',
    linkNote: (url: string) =>
      `Se il pulsante non funziona, copia e incolla questo link nel tuo browser: ${url}`,
    validNote: 'Questo link è valido per 7 giorni.',
    lastNote: 'Questo è l’ultimo promemoria per questo invito.',
  },
  ES: {
    title: 'Tu invitación te espera',
    preview: (coachName: string) => `${coachName} te espera en OpenAthlete`,
    description: (coachName: string) =>
      `${coachName} te ha invitado a unirte a OpenAthlete como atleta. Tu invitación sigue abierta: solo falta crear tu cuenta.`,
    buttonLabel: 'Crear mi cuenta',
    linkNote: (url: string) =>
      `Si el botón no funciona, copia y pega este enlace en tu navegador: ${url}`,
    validNote: 'Este enlace es válido durante 7 días.',
    lastNote: 'Es el último recordatorio de esta invitación.',
  },
  PT_BR: {
    title: 'Seu convite está esperando',
    preview: (coachName: string) =>
      `${coachName} espera por você no OpenAthlete`,
    description: (coachName: string) =>
      `${coachName} convidou você a entrar no OpenAthlete como atleta. Seu convite continua aberto: só falta criar sua conta.`,
    buttonLabel: 'Criar minha conta',
    linkNote: (url: string) =>
      `Se o botão não funcionar, copie e cole este link no seu navegador: ${url}`,
    validNote: 'Este link é válido por 7 dias.',
    lastNote: 'Este é o último lembrete deste convite.',
  },
  DE: {
    title: 'Deine Einladung wartet auf dich',
    preview: (coachName: string) =>
      `${coachName} wartet auf OpenAthlete auf dich`,
    description: (coachName: string) =>
      `${coachName} hat dich eingeladen, OpenAthlete als Athlet beizutreten. Deine Einladung ist noch offen: Du musst nur noch dein Konto erstellen.`,
    buttonLabel: 'Mein Konto erstellen',
    linkNote: (url: string) =>
      `Falls der Button nicht funktioniert, kopiere diesen Link in deinen Browser: ${url}`,
    validNote: 'Dieser Link ist 7 Tage gültig.',
    lastNote: 'Das ist die letzte Erinnerung an diese Einladung.',
  },
  PL: {
    title: 'Twoje zaproszenie czeka',
    preview: (coachName: string) =>
      `${coachName} czeka na Ciebie w OpenAthlete`,
    description: (coachName: string) =>
      `${coachName} zaprasza Cię do OpenAthlete jako zawodnika. Zaproszenie jest nadal otwarte: wystarczy założyć konto.`,
    buttonLabel: 'Załóż konto',
    linkNote: (url: string) =>
      `Jeśli przycisk nie działa, skopiuj ten link i wklej go w przeglądarce: ${url}`,
    validNote: 'Ten link jest ważny przez 7 dni.',
    lastNote: 'To ostatnie przypomnienie o tym zaproszeniu.',
  },
  NL: {
    title: 'Je uitnodiging wacht op je',
    preview: (coachName: string) => `${coachName} wacht op je op OpenAthlete`,
    description: (coachName: string) =>
      `${coachName} heeft je uitgenodigd om als atleet lid te worden van OpenAthlete. Je uitnodiging staat nog open: je hoeft alleen nog je account aan te maken.`,
    buttonLabel: 'Mijn account aanmaken',
    linkNote: (url: string) =>
      `Werkt de knop niet? Kopieer deze link en plak hem in je browser: ${url}`,
    validNote: 'Deze link is 7 dagen geldig.',
    lastNote: 'Dit is de laatste herinnering voor deze uitnodiging.',
  },
} as const;

/**
 * Reminds a person without an account of their coach's invitation. A service
 * message about that invitation: nothing about the product or its plans.
 */
export function buildAthleteInvitationReminderEmail({
  coachName,
  url,
  last,
  footer,
  language,
}: {
  coachName: string;
  url: string;
  /** Nothing follows this reminder */
  last: boolean;
  footer: EmailFooter;
  language: EmailLanguage;
}) {
  const t = translations[language];
  const blocks = [
    heading(t.title),
    paragraph(t.description(coachName)),
    button({ href: url, label: t.buttonLabel }),
    note(t.linkNote(url)),
    note(last ? `${t.validNote} ${t.lastNote}` : t.validNote),
  ];
  return {
    subject: t.preview(coachName),
    ...renderEmail({
      language,
      title: t.title,
      preview: t.preview(coachName),
      blocks,
      footer,
    }),
  };
}
