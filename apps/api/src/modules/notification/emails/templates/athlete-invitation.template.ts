import { EmailLanguage } from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';

import { button, heading, note, paragraph } from '../core/blocks';
import { renderEmail } from '../core/layout';

const translations = {
  ES: {
    title: 'Invitación para unirte a OpenAthlete',
    preview: (coachName: string) =>
      `${coachName} te invita a unirte a OpenAthlete`,
    description: (coachName: string) =>
      `Crea tu cuenta para recibir las sesiones que ${coachName} prepara para ti.`,
    perks: [
      'Gratis para ti: los atletas nunca pagan por ser entrenados aquí.',
      'Tus sesiones en tu calendario y en tu reloj (Garmin, Coros, Suunto).',
      'Tu historial sigue siendo tuyo: puedes exportarlo o dejar a tu entrenador en cualquier momento.',
    ],
    buttonLabel: 'Crear mi cuenta',
    linkNote: (url: string) =>
      `Si el botón no funciona, copia y pega este enlace en tu navegador: ${url}`,
    expiryNote:
      'Esta invitación es válida durante 7 días. Si no te interesa, puedes ignorar este correo.',
  },
  FR: {
    title: 'Invitation à rejoindre OpenAthlete',
    preview: (coachName: string) =>
      `${coachName} vous invite à rejoindre OpenAthlete`,
    description: (coachName: string) =>
      `Créez votre compte pour recevoir les séances que ${coachName} prépare pour vous.`,
    perks: [
      'Gratuit pour vous : un athlète ne paie jamais pour être coaché ici.',
      'Vos séances dans votre calendrier et sur votre montre (Garmin, Coros, Suunto).',
      "Votre historique reste à vous : vous pouvez l'exporter ou quitter votre coach à tout moment.",
    ],
    buttonLabel: 'Créer mon compte',
    linkNote: (url: string) =>
      `Si le bouton ne fonctionne pas, copiez-collez ce lien dans votre navigateur : ${url}`,
    expiryNote:
      "Cette invitation est valable pendant 7 jours. Si vous n'êtes pas intéressé, vous pouvez ignorer cet email.",
  },
  EN: {
    title: 'Invitation to join OpenAthlete',
    preview: (coachName: string) =>
      `${coachName} invites you to join OpenAthlete`,
    description: (coachName: string) =>
      `Create your account to get the sessions ${coachName} plans for you.`,
    perks: [
      'Free for you: athletes never pay to be coached here.',
      'Your sessions in your calendar and on your watch (Garmin, Coros, Suunto).',
      'Your history stays yours: you can export it or leave your coach at any time.',
    ],
    buttonLabel: 'Create my account',
    linkNote: (url: string) =>
      `If the button doesn't work, copy and paste this link into your browser: ${url}`,
    expiryNote:
      'This invitation is valid for 7 days. If you are not interested, you can ignore this email.',
  },
  IT: {
    title: 'Invito a unirsi a OpenAthlete',
    preview: (coachName: string) =>
      `${coachName} ti invita a unirti a OpenAthlete`,
    description: (coachName: string) =>
      `Crea il tuo account per ricevere le sedute che ${coachName} prepara per te.`,
    perks: [
      'Gratis per te: qui un atleta non paga mai per essere seguito.',
      "Le tue sedute nel calendario e sull'orologio (Garmin, Coros, Suunto).",
      'Il tuo storico resta tuo: puoi esportarlo o lasciare il coach in qualsiasi momento.',
    ],
    buttonLabel: 'Crea il mio account',
    linkNote: (url: string) =>
      `Se il pulsante non funziona, copia e incolla questo link nel tuo browser: ${url}`,
    expiryNote:
      'Questo invito è valido per 7 giorni. Se non sei interessato, puoi ignorare questa email.',
  },
  PT_BR: {
    title: 'Convite para entrar no OpenAthlete',
    preview: (coachName: string) =>
      `${coachName} convida você a entrar no OpenAthlete`,
    description: (coachName: string) =>
      `Crie sua conta para receber os treinos que ${coachName} prepara para você.`,
    perks: [
      'Grátis para você: atletas nunca pagam para ser treinados aqui.',
      'Seus treinos no calendário e no relógio (Garmin, Coros, Suunto).',
      'Seu histórico continua sendo seu: você pode exportá-lo ou deixar seu treinador quando quiser.',
    ],
    buttonLabel: 'Criar minha conta',
    linkNote: (url: string) =>
      `Se o botão não funcionar, copie e cole este link no seu navegador: ${url}`,
    expiryNote:
      'Este convite é válido por 7 dias. Se não tiver interesse, você pode ignorar este e-mail.',
  },
  DE: {
    title: 'Einladung zu OpenAthlete',
    preview: (coachName: string) => `${coachName} lädt dich zu OpenAthlete ein`,
    description: (coachName: string) =>
      `Erstelle dein Konto, um die Einheiten zu erhalten, die ${coachName} für dich plant.`,
    perks: [
      'Für dich kostenlos: Athleten zahlen hier nie fürs Coaching.',
      'Deine Einheiten im Kalender und auf deiner Uhr (Garmin, Coros, Suunto).',
      'Dein Verlauf bleibt deiner: Du kannst ihn jederzeit exportieren oder deinen Coach verlassen.',
    ],
    buttonLabel: 'Konto erstellen',
    linkNote: (url: string) =>
      `Falls der Button nicht funktioniert, kopiere diesen Link in deinen Browser: ${url}`,
    expiryNote:
      'Diese Einladung ist 7 Tage gültig. Wenn du kein Interesse hast, kannst du diese E-Mail ignorieren.',
  },
  PL: {
    title: 'Zaproszenie do OpenAthlete',
    preview: (coachName: string) => `${coachName} zaprasza Cię do OpenAthlete`,
    description: (coachName: string) =>
      `Załóż konto, aby otrzymywać treningi, które ${coachName} dla Ciebie planuje.`,
    perks: [
      'Dla Ciebie za darmo: zawodnicy nigdy nie płacą tu za prowadzenie przez trenera.',
      'Twoje treningi w kalendarzu i na zegarku (Garmin, Coros, Suunto).',
      'Twoja historia pozostaje Twoja: możesz ją wyeksportować lub odejść od trenera w każdej chwili.',
    ],
    buttonLabel: 'Załóż konto',
    linkNote: (url: string) =>
      `Jeśli przycisk nie działa, skopiuj ten link i wklej go w przeglądarce: ${url}`,
    expiryNote:
      'To zaproszenie jest ważne przez 7 dni. Jeśli Cię nie interesuje, możesz zignorować tę wiadomość.',
  },
  NL: {
    title: 'Uitnodiging voor OpenAthlete',
    preview: (coachName: string) =>
      `${coachName} nodigt je uit voor OpenAthlete`,
    description: (coachName: string) =>
      `Maak je account aan om de trainingen te ontvangen die ${coachName} voor je plant.`,
    perks: [
      'Gratis voor jou: atleten betalen hier nooit voor coaching.',
      'Je trainingen in je kalender en op je horloge (Garmin, Coros, Suunto).',
      'Je geschiedenis blijft van jou: je kunt die altijd exporteren of je coach verlaten.',
    ],
    buttonLabel: 'Account aanmaken',
    linkNote: (url: string) =>
      `Werkt de knop niet? Kopieer deze link en plak hem in je browser: ${url}`,
    expiryNote:
      'Deze uitnodiging is 7 dagen geldig. Heb je geen interesse, dan kun je deze e-mail negeren.',
  },
} as const;

export function buildAthleteInvitationEmail({
  coachName,
  url,
  language = Language.FR,
}: {
  coachName: string;
  url: string;
  language?: EmailLanguage;
}) {
  const t = translations[language];
  // Who invites comes first, in the inbox as in the email: the athlete knows
  // their coach, not OpenAthlete
  const subject = t.preview(coachName);

  const blocks = [
    heading(subject),
    paragraph(t.description(coachName)),
    // What the coach's own link page tells: the same promises by email
    ...t.perks.map((perk) => paragraph(perk)),
    button({ href: url, label: t.buttonLabel }),
    note(t.linkNote(url)),
    note(t.expiryNote),
  ];

  return {
    subject,
    ...renderEmail({ language, title: t.title, preview: subject, blocks }),
  };
}
