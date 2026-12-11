import { CoachInvitationNewProps, EmailLanguage } from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';

import { WEBSITE_LOCALES } from '../../lifecycle/email-lists';
import { button, heading, note, paragraph } from '../core/blocks';
import { formatEuros } from '../core/format';
import { renderEmail } from '../core/layout';

const translations = {
  ES: {
    title: 'Invitación para unirte a OpenAthlete',
    preview: (athleteName: string) =>
      `${athleteName} te invita a unirte a OpenAthlete`,
    buttonLabel: 'Crear mi cuenta',
    linkNote: (url: string) =>
      `Si el botón no funciona, copia y pega este enlace en tu navegador: ${url}`,
    expiryNote:
      'Esta invitación es válida durante 7 días. Si no te interesa, puedes ignorar este correo.',
  },
  FR: {
    title: 'Invitation à rejoindre OpenAthlete',
    preview: (athleteName: string) =>
      `${athleteName} vous invite à rejoindre OpenAthlete en tant que coach`,
    buttonLabel: 'Créer mon compte',
    linkNote: (url: string) =>
      `Si le bouton ne fonctionne pas, copiez-collez ce lien dans votre navigateur : ${url}`,
    expiryNote:
      "Cette invitation est valable pendant 7 jours. Si vous n'êtes pas intéressé, vous pouvez ignorer cet email.",
  },
  EN: {
    title: 'Invitation to join OpenAthlete',
    preview: (athleteName: string) =>
      `${athleteName} invites you to join OpenAthlete as a coach`,
    buttonLabel: 'Create my account',
    linkNote: (url: string) =>
      `If the button doesn't work, copy and paste this link into your browser: ${url}`,
    expiryNote:
      'This invitation is valid for 7 days. If you are not interested, you can ignore this email.',
  },
  IT: {
    title: 'Invito a unirsi a OpenAthlete',
    preview: (athleteName: string) =>
      `${athleteName} ti invita a unirti a OpenAthlete come coach`,
    buttonLabel: 'Crea il mio account',
    linkNote: (url: string) =>
      `Se il pulsante non funziona, copia e incolla questo link nel tuo browser: ${url}`,
    expiryNote:
      'Questo invito è valido per 7 giorni. Se non sei interessato, puoi ignorare questa email.',
  },
  PT_BR: {
    title: 'Convite para entrar no OpenAthlete',
    preview: (athleteName: string) =>
      `${athleteName} convida você a entrar no OpenAthlete como treinador`,
    buttonLabel: 'Criar minha conta',
    linkNote: (url: string) =>
      `Se o botão não funcionar, copie e cole este link no seu navegador: ${url}`,
    expiryNote:
      'Este convite é válido por 7 dias. Se não tiver interesse, você pode ignorar este e-mail.',
  },
  DE: {
    title: 'Einladung zu OpenAthlete',
    preview: (athleteName: string) =>
      `${athleteName} lädt dich als Coach zu OpenAthlete ein`,
    buttonLabel: 'Konto erstellen',
    linkNote: (url: string) =>
      `Falls der Button nicht funktioniert, kopiere diesen Link in deinen Browser: ${url}`,
    expiryNote:
      'Diese Einladung ist 7 Tage gültig. Wenn du kein Interesse hast, kannst du diese E-Mail ignorieren.',
  },
  PL: {
    title: 'Zaproszenie do OpenAthlete',
    preview: (athleteName: string) =>
      `${athleteName} zaprasza Cię do OpenAthlete jako trenera`,
    buttonLabel: 'Załóż konto',
    linkNote: (url: string) =>
      `Jeśli przycisk nie działa, skopiuj ten link i wklej go w przeglądarce: ${url}`,
    expiryNote:
      'To zaproszenie jest ważne przez 7 dni. Jeśli Cię nie interesuje, możesz zignorować tę wiadomość.',
  },
  NL: {
    title: 'Uitnodiging voor OpenAthlete',
    preview: (athleteName: string) =>
      `${athleteName} nodigt je uit voor OpenAthlete als coach`,
    buttonLabel: 'Account aanmaken',
    linkNote: (url: string) =>
      `Werkt de knop niet? Kopieer deze link en plak hem in je browser: ${url}`,
    expiryNote:
      'Deze uitnodiging is 7 dagen geldig. Heb je geen interesse, dan kun je deze e-mail negeren.',
  },
} as const;

/** What an invited coach asks before signing up: what it costs, for whom, and how to move */
const pitch = {
  FR: {
    already: (name: string) =>
      `${name} s’entraîne déjà sur OpenAthlete. Avec un compte coach, vous voyez son calendrier, ses activités et sa charge d’entraînement, et vous planifiez ses séances.`,
    forYouPaid: (free: number, price: string) =>
      `Pour vous : gratuit jusqu’à ${free} athlètes, puis un forfait fixe à partir de ${price} par mois, jamais un prix par athlète.`,
    forYouFree: 'Pour vous : c’est gratuit.',
    forAthletes:
      'Pour vos athlètes : l’app est gratuite, et vos séances arrivent sur leur montre Garmin, COROS ou Suunto.',
    migration:
      'Vous venez de TrainingPeaks ou de Nolio ? Vos séances s’importent : plans et bibliothèque depuis TrainingPeaks, séances exportées en fichiers depuis Nolio.',
    withUs: 'Et on peut le faire avec vous.',
    siteLink: 'Voir comment ça marche pour les coachs',
  },
  EN: {
    already: (name: string) =>
      `${name} already trains on OpenAthlete. With a coach account, you see their calendar, activities and training load, and you plan their sessions.`,
    forYouPaid: (free: number, price: string) =>
      `For you: free up to ${free} athletes, then a flat plan from ${price} a month, never a price per athlete.`,
    forYouFree: 'For you: it’s free.',
    forAthletes:
      'For your athletes: the app is free, and your sessions reach their Garmin, COROS or Suunto watch.',
    migration:
      'Coming from TrainingPeaks or Nolio? Your sessions come with you: plans and library from TrainingPeaks, sessions exported as files from Nolio.',
    withUs: 'And we can do it with you.',
    siteLink: 'See how it works for coaches',
  },
  IT: {
    already: (name: string) =>
      `${name} si allena già su OpenAthlete. Con un account coach vedi il suo calendario, le sue attività e il carico di allenamento, e pianifichi le sue sedute.`,
    forYouPaid: (free: number, price: string) =>
      `Per te: gratis fino a ${free} atleti, poi una tariffa fissa a partire da ${price} al mese, mai un prezzo per atleta.`,
    forYouFree: 'Per te: è gratis.',
    forAthletes:
      'Per i tuoi atleti: l’app è gratuita, e le tue sedute arrivano sul loro orologio Garmin, COROS o Suunto.',
    migration:
      'Arrivi da TrainingPeaks o da Nolio? Le tue sedute si importano: piani e libreria da TrainingPeaks, sedute esportate in file da Nolio.',
    withUs: 'E possiamo farlo insieme a te.',
    siteLink: 'Scopri come funziona per i coach',
  },
  ES: {
    already: (name: string) =>
      `${name} ya entrena en OpenAthlete. Con una cuenta de entrenador ves su calendario, sus actividades y su carga de entrenamiento, y planificas sus sesiones.`,
    forYouPaid: (free: number, price: string) =>
      `Para ti: gratis hasta ${free} atletas, luego una tarifa fija desde ${price} al mes, nunca un precio por atleta.`,
    forYouFree: 'Para ti: es gratis.',
    forAthletes:
      'Para tus atletas: la app es gratuita, y tus sesiones llegan a su reloj Garmin, COROS o Suunto.',
    migration:
      '¿Vienes de TrainingPeaks o de Nolio? Tus sesiones se importan: planes y biblioteca desde TrainingPeaks, sesiones exportadas en archivos desde Nolio.',
    withUs: 'Y podemos hacerlo contigo.',
    siteLink: 'Ver cómo funciona para entrenadores',
  },
  PT_BR: {
    already: (name: string) =>
      `${name} já treina no OpenAthlete. Com uma conta de treinador, você vê o calendário, as atividades e a carga de treino, e planeja os treinos.`,
    forYouPaid: (free: number, price: string) =>
      `Para você: grátis até ${free} atletas, depois um plano fixo a partir de ${price} por mês, nunca um preço por atleta.`,
    forYouFree: 'Para você: é grátis.',
    forAthletes:
      'Para seus atletas: o app é gratuito, e seus treinos chegam ao relógio Garmin, COROS ou Suunto deles.',
    migration:
      'Vem do TrainingPeaks ou do Nolio? Seus treinos vêm junto: planos e biblioteca do TrainingPeaks, treinos exportados em arquivos do Nolio.',
    withUs: 'E podemos fazer isso com você.',
    siteLink: 'Ver como funciona para treinadores',
  },
  DE: {
    already: (name: string) =>
      `${name} trainiert schon mit OpenAthlete. Mit einem Coach-Konto siehst du Kalender, Aktivitäten und Trainingsbelastung und planst die Einheiten.`,
    forYouPaid: (free: number, price: string) =>
      `Für dich: kostenlos bis ${free} Athleten, danach ein Festpreis ab ${price} im Monat, nie ein Preis pro Athlet.`,
    forYouFree: 'Für dich: kostenlos.',
    forAthletes:
      'Für deine Athleten: Die App ist kostenlos, und deine Einheiten landen auf ihrer Garmin-, COROS- oder Suunto-Uhr.',
    migration:
      'Du kommst von TrainingPeaks oder Nolio? Deine Einheiten kommen mit: Pläne und Bibliothek aus TrainingPeaks, als Dateien exportierte Einheiten aus Nolio.',
    withUs: 'Und wir können das mit dir zusammen machen.',
    siteLink: 'So funktioniert es für Coaches',
  },
  PL: {
    already: (name: string) =>
      `${name} już trenuje w OpenAthlete. Z kontem trenera widzisz kalendarz, aktywności i obciążenie treningowe oraz planujesz treningi.`,
    forYouPaid: (free: number, price: string) =>
      `Dla Ciebie: za darmo do ${free} zawodników, potem stała opłata od ${price} miesięcznie, nigdy cena za zawodnika.`,
    forYouFree: 'Dla Ciebie: za darmo.',
    forAthletes:
      'Dla Twoich zawodników: aplikacja jest darmowa, a Twoje treningi trafiają na ich zegarek Garmin, COROS lub Suunto.',
    migration:
      'Przechodzisz z TrainingPeaks lub Nolio? Twoje treningi przechodzą z Tobą: plany i biblioteka z TrainingPeaks, treningi wyeksportowane do plików z Nolio.',
    withUs: 'I możemy zrobić to razem z Tobą.',
    siteLink: 'Zobacz, jak to działa dla trenerów',
  },
  NL: {
    already: (name: string) =>
      `${name} traint al op OpenAthlete. Met een coachaccount zie je de kalender, activiteiten en trainingsbelasting, en plan je de trainingen.`,
    forYouPaid: (free: number, price: string) =>
      `Voor jou: gratis tot ${free} atleten, daarna een vast bedrag vanaf ${price} per maand, nooit een prijs per atleet.`,
    forYouFree: 'Voor jou: gratis.',
    forAthletes:
      'Voor je atleten: de app is gratis, en je trainingen komen op hun Garmin-, COROS- of Suunto-horloge.',
    migration:
      'Kom je van TrainingPeaks of Nolio? Je trainingen verhuizen mee: schema’s en bibliotheek uit TrainingPeaks, als bestand geëxporteerde trainingen uit Nolio.',
    withUs: 'En we kunnen het samen met je doen.',
    siteLink: 'Bekijk hoe het werkt voor coaches',
  },
} as const;

export function buildCoachInvitationNewEmail({
  athleteName,
  url,
  pricing = null,
  migrationHelp = false,
  hosted = false,
  language = Language.FR,
}: CoachInvitationNewProps & { language?: EmailLanguage }) {
  const t = translations[language];
  const p = pitch[language];
  const title = t.title;
  const preview = t.preview(athleteName);

  const blocks = [
    heading(title),
    paragraph(p.already(athleteName)),
    paragraph(
      pricing
        ? p.forYouPaid(
            pricing.freeAthletes,
            formatEuros(language, pricing.monthFromCents),
          )
        : p.forYouFree,
    ),
    paragraph(p.forAthletes),
    paragraph(migrationHelp ? `${p.migration} ${p.withUs}` : p.migration),
    button({ href: url, label: t.buttonLabel }),
    // The website is ours: a self-hosted instance links nowhere outside
    ...(hosted
      ? [
          paragraph({
            href: `https://openathlete.org${language === 'EN' ? '' : `/${WEBSITE_LOCALES[language]}`}/coaches`,
            label: p.siteLink,
          }),
        ]
      : []),
    note(t.linkNote(url)),
    note(t.expiryNote),
  ];

  return renderEmail({ language, title, preview, blocks });
}
