import { EmailLanguage } from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';

import { button, heading, note, paragraph } from '../core/blocks';
import { renderEmail } from '../core/layout';

interface Texts {
  title: (athlete: string) => string;
  body: (athlete: string) => string;
  buttonLabel: string;
  /** The athletes still to bring: the question, and its link */
  nextAsk: string;
  nextLink: string;
  note: string;
}

/**
 * To a coach whose first athletes arrive: the moment to plan a first
 * session, while the athlete has the app open. About their own invitation,
 * and sent for the first few athletes only.
 */
const translations: Record<EmailLanguage, Texts> = {
  FR: {
    title: (athlete) => `${athlete} vous a rejoint`,
    body: (athlete) =>
      `${athlete} fait maintenant partie de vos athlètes. Planifiez une première séance : elle apparaît aussitôt dans son calendrier, et sur sa montre une fois connectée.`,
    buttonLabel: 'Planifier une première séance',
    nextAsk: "D'autres athlètes à faire venir ?",
    nextLink: "Inviter d'autres athlètes",
    note: "Ce message accompagne l'arrivée de vos premiers athlètes ; il ne sera pas envoyé pour les suivants.",
  },
  EN: {
    title: (athlete) => `${athlete} has joined you`,
    body: (athlete) =>
      `${athlete} is now one of your athletes. Plan a first session: it shows at once in their calendar, and on their watch once it is connected.`,
    buttonLabel: 'Plan a first session',
    nextAsk: 'More athletes to bring in?',
    nextLink: 'Invite more athletes',
    note: 'You get this message for your first athletes only.',
  },
  IT: {
    title: (athlete) => `${athlete} è ora tra i tuoi atleti`,
    body: (athlete) =>
      `${athlete} fa ora parte dei tuoi atleti. Pianifica un primo allenamento: compare subito nel suo calendario, e sul suo orologio una volta collegato.`,
    buttonLabel: 'Pianifica un primo allenamento',
    nextAsk: 'Altri atleti da far arrivare?',
    nextLink: 'Invita altri atleti',
    note: "Questo messaggio accompagna l'arrivo dei tuoi primi atleti; non verrà inviato per i successivi.",
  },
  ES: {
    title: (athlete) => `${athlete} se ha unido a ti`,
    body: (athlete) =>
      `${athlete} ya forma parte de tus atletas. Planifica una primera sesión: aparece al instante en su calendario, y en su reloj una vez conectado.`,
    buttonLabel: 'Planificar una primera sesión',
    nextAsk: '¿Más atletas por traer?',
    nextLink: 'Invitar a más atletas',
    note: 'Este mensaje acompaña la llegada de tus primeros atletas; no se enviará para los siguientes.',
  },
  PT_BR: {
    title: (athlete) => `${athlete} se juntou a você`,
    body: (athlete) =>
      `${athlete} agora faz parte dos seus atletas. Planeje um primeiro treino: ele aparece na hora no calendário do atleta, e no relógio assim que for conectado.`,
    buttonLabel: 'Planejar um primeiro treino',
    nextAsk: 'Mais atletas para trazer?',
    nextLink: 'Convidar mais atletas',
    note: 'Esta mensagem acompanha a chegada dos seus primeiros atletas; não será enviada para os próximos.',
  },
  DE: {
    title: (athlete) => `${athlete} hat sich dir angeschlossen`,
    body: (athlete) =>
      `${athlete} gehört jetzt zu deinen Athleten. Plane eine erste Einheit: Sie erscheint sofort im Kalender des Athleten und auf der Uhr, sobald diese verbunden ist.`,
    buttonLabel: 'Erste Einheit planen',
    nextAsk: 'Kommen noch weitere Athleten dazu?',
    nextLink: 'Weitere Athleten einladen',
    note: 'Diese Nachricht begleitet die Ankunft deiner ersten Athleten; für die nächsten wird sie nicht mehr gesendet.',
  },
  PL: {
    title: (athlete) => `${athlete} dołącza do Ciebie`,
    body: (athlete) =>
      `${athlete} jest teraz wśród Twoich zawodników. Zaplanuj pierwszy trening: od razu pojawi się w kalendarzu, a na zegarku po jego połączeniu.`,
    buttonLabel: 'Zaplanuj pierwszy trening',
    nextAsk: 'Masz kolejnych zawodników?',
    nextLink: 'Zaproś kolejnych zawodników',
    note: 'Ta wiadomość towarzyszy pierwszym zawodnikom; przy kolejnych nie będzie wysyłana.',
  },
  NL: {
    title: (athlete) => `${athlete} heeft zich bij je aangesloten`,
    body: (athlete) =>
      `${athlete} hoort nu bij je atleten. Plan een eerste training: die staat meteen in de kalender, en op het horloge zodra het gekoppeld is.`,
    buttonLabel: 'Een eerste training plannen',
    nextAsk: 'Komen er nog meer atleten bij?',
    nextLink: 'Meer atleten uitnodigen',
    note: 'Dit bericht hoort bij de komst van je eerste atleten; voor de volgende wordt het niet meer verstuurd.',
  },
};

export function buildAthleteJoinedEmail({
  athleteName,
  url,
  inviteUrl,
  language = Language.FR,
}: {
  athleteName: string;
  url: string;
  /** Where the coach invites the next athletes */
  inviteUrl: string;
  language?: EmailLanguage;
}) {
  const t = translations[language];
  const title = t.title(athleteName);
  return {
    // Who arrived, where the fixed subject says "an athlete"
    subject: title,
    ...renderEmail({
      language,
      title,
      preview: title,
      blocks: [
        heading(title),
        paragraph(t.body(athleteName)),
        button({ href: url, label: t.buttonLabel }),
        paragraph(`${t.nextAsk} `, { href: inviteUrl, label: t.nextLink }),
        note(t.note),
      ],
    }),
  };
}
