import { EmailLanguage } from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';

import { button, heading, note, paragraph, signature } from '../core/blocks';
import { renderEmail } from '../core/layout';

const translations = {
  FR: {
    title: 'Votre compte est prêt',
    preview: 'Une étape avant de voir vos séances : relier votre montre.',
    greeting: (name?: string) => (name ? `Bonjour ${name},` : 'Bonjour,'),
    body: "Première chose à faire : relier votre montre ou Strava. OpenAthlete récupère alors votre historique et calcule votre charge d'entraînement, sans rien à saisir.",
    button: 'Relier ma montre',
    providers:
      "Garmin, Polar, Suunto, COROS et Strava sont pris en charge. L'import prend quelques minutes.",
    postscript:
      'P.S. Vous préparez une course en ce moment ? Répondez avec son nom, je lis tout.',
    coach: {
      title: 'Votre espace coach est prêt',
      preview: 'Une étape avant de planifier : inviter vos athlètes.',
      body: 'Première chose à faire : inviter vos athlètes. Envoyez-leur votre lien : ils créent leur compte gratuitement, relient leur montre, et leurs sorties vous parviennent sans rien à saisir.',
      button: 'Inviter mes athlètes',
      note: "Pas encore le moment d'inviter ? Un athlète de démo vous attend dans votre espace coach pour essayer la planification.",
      postscript:
        "P.S. Vous venez d'un autre outil ? Répondez avec son nom, je vous dis comment reprendre ici vos plans d'entraînement.",
    },
  },
  EN: {
    title: 'Your account is ready',
    preview: 'One step before your sessions show up: connect your watch.',
    greeting: (name?: string) => (name ? `Hi ${name},` : 'Hi,'),
    body: 'First thing to do: connect your watch or Strava. OpenAthlete then pulls in your history and works out your training load, with nothing to type in.',
    button: 'Connect my watch',
    providers:
      'Garmin, Polar, Suunto, COROS and Strava are supported. The import takes a few minutes.',
    postscript:
      'P.S. Training for a race right now? Reply with its name, I read every reply.',
    coach: {
      title: 'Your coach space is ready',
      preview: 'One step before planning: invite your athletes.',
      body: 'First thing to do: invite your athletes. Send them your link: they create their account for free, connect their watch, and their activities reach you with nothing to type in.',
      button: 'Invite my athletes',
      note: 'Not ready to invite yet? A demo athlete is waiting in your coach space so you can try planning.',
      postscript:
        'P.S. Coming from another tool? Reply with its name, I will tell you how to bring your plans over.',
    },
  },
  IT: {
    title: 'Il tuo account è pronto',
    preview: 'Un passo prima di vedere le tue sessioni: collega l’orologio.',
    greeting: (name?: string) => (name ? `Ciao ${name},` : 'Ciao,'),
    body: 'Prima cosa da fare: collega il tuo orologio o Strava. OpenAthlete recupera il tuo storico e calcola il carico di allenamento, senza nulla da inserire a mano.',
    button: 'Collega il mio orologio',
    providers:
      'Sono supportati Garmin, Polar, Suunto, COROS e Strava. L’importazione richiede qualche minuto.',
    postscript:
      'P.S. Stai preparando una gara? Rispondi con il suo nome, leggo tutte le risposte.',
    coach: {
      title: 'Il tuo spazio coach è pronto',
      preview: 'Un passo prima di pianificare: invita i tuoi atleti.',
      body: 'Prima cosa da fare: invita i tuoi atleti. Invia loro il tuo link: creano il loro account gratis, collegano l’orologio e le loro attività arrivano da te senza nulla da inserire a mano.',
      button: 'Invita i miei atleti',
      note: 'Non te la senti ancora di invitare? Un atleta demo ti aspetta nel tuo spazio coach per provare la pianificazione.',
      postscript:
        'P.S. Arrivi da un altro strumento? Rispondi con il suo nome, ti dico come portare qui i tuoi piani.',
    },
  },
  ES: {
    title: 'Tu cuenta está lista',
    preview: 'Un paso antes de ver tus sesiones: conectar tu reloj.',
    greeting: (name?: string) => (name ? `Hola, ${name}:` : 'Hola:'),
    body: 'Lo primero: conecta tu reloj o Strava. OpenAthlete trae tu historial y calcula tu carga de entrenamiento, sin que tengas que escribir nada.',
    button: 'Conectar mi reloj',
    providers:
      'Funciona con Garmin, Polar, Suunto, COROS y Strava. La importación tarda unos minutos.',
    postscript:
      'P. D.: ¿Preparas alguna carrera? Responde con su nombre, leo todas las respuestas.',
    coach: {
      title: 'Tu espacio de entrenador está listo',
      preview: 'Un paso antes de planificar: invitar a tus atletas.',
      body: 'Lo primero: invita a tus atletas. Envíales tu enlace: crean su cuenta gratis, conectan su reloj y sus actividades te llegan sin que nadie tenga que escribir nada.',
      button: 'Invitar a mis atletas',
      note: '¿Aún no quieres invitar a nadie? Un atleta de demostración te espera en tu espacio de entrenador para probar la planificación.',
      postscript:
        'P. D.: ¿Vienes de otra herramienta? Responde con su nombre y te digo cómo traer tus planes.',
    },
  },
  PT_BR: {
    title: 'Sua conta está pronta',
    preview: 'Um passo antes de ver seus treinos: conectar seu relógio.',
    greeting: (name?: string) => (name ? `Olá, ${name},` : 'Olá,'),
    body: 'Primeiro passo: conecte seu relógio ou o Strava. O OpenAthlete traz seu histórico e calcula sua carga de treino, sem nada para digitar.',
    button: 'Conectar meu relógio',
    providers:
      'Garmin, Polar, Suunto, COROS e Strava são compatíveis. A importação leva alguns minutos.',
    postscript:
      'P.S.: Está se preparando para alguma prova? Responda com o nome dela, eu leio todas as respostas.',
    coach: {
      title: 'Seu espaço de treinador está pronto',
      preview: 'Um passo antes de planejar: convidar seus atletas.',
      body: 'Primeiro passo: convide seus atletas. Envie seu link: eles criam a conta de graça, conectam o relógio e as atividades chegam até você sem nada para digitar.',
      button: 'Convidar meus atletas',
      note: 'Ainda não quer convidar ninguém? Um atleta de demonstração espera por você no espaço de treinador para testar o planejamento.',
      postscript:
        'P.S.: Vem de outra ferramenta? Responda com o nome dela e eu explico como trazer seus planos.',
    },
  },
  DE: {
    title: 'Dein Konto ist bereit',
    preview:
      'Noch ein Schritt, bis deine Einheiten erscheinen: Verbinde deine Uhr.',
    greeting: (name?: string) => (name ? `Hallo ${name},` : 'Hallo,'),
    body: 'Als Erstes: Verbinde deine Uhr oder Strava. OpenAthlete importiert dann deinen Verlauf und berechnet deine Trainingsbelastung, ganz ohne Eintippen.',
    button: 'Uhr verbinden',
    providers:
      'Garmin, Polar, Suunto, COROS und Strava werden unterstützt. Der Import dauert ein paar Minuten.',
    postscript:
      'P.S. Bereitest du dich gerade auf einen Wettkampf vor? Antworte mit seinem Namen, ich lese jede Antwort.',
    coach: {
      title: 'Dein Coach-Bereich ist bereit',
      preview: 'Ein Schritt vor dem Planen: deine Athleten einladen.',
      body: 'Als Erstes: Lade deine Athleten ein. Schick ihnen deinen Link: Sie erstellen kostenlos ihr Konto, verbinden ihre Uhr, und ihre Aktivitäten kommen bei dir an, ohne dass jemand etwas eintippt.',
      button: 'Meine Athleten einladen',
      note: 'Noch nicht so weit? In deinem Coach-Bereich wartet ein Demo-Athlet, an dem du die Planung ausprobieren kannst.',
      postscript:
        'P.S. Kommst du von einem anderen Tool? Antworte mit dem Namen, ich sage dir, wie du deine Pläne mitnimmst.',
    },
  },
  PL: {
    title: 'Twoje konto jest gotowe',
    preview:
      'Jeszcze jeden krok, zanim pojawią się Twoje treningi: połącz zegarek.',
    greeting: (name?: string) => (name ? `Cześć ${name},` : 'Cześć,'),
    body: 'Na początek połącz swój zegarek albo Stravę. OpenAthlete pobierze wtedy Twoją historię i wyliczy Twoje obciążenie treningowe, bez wpisywania czegokolwiek.',
    button: 'Połącz zegarek',
    providers:
      'Obsługujemy Garmin, Polar, Suunto, COROS i Stravę. Import trwa kilka minut.',
    postscript:
      'PS Przygotowujesz się teraz do jakichś zawodów? Odpisz z ich nazwą, czytam każdą odpowiedź.',
    coach: {
      title: 'Twoja przestrzeń trenera jest gotowa',
      preview: 'Jeden krok przed planowaniem: zaproś swoich zawodników.',
      body: 'Na początek zaproś swoich zawodników. Wyślij im swój link: zakładają konto za darmo, łączą zegarek, a ich aktywności trafiają do Ciebie bez wpisywania czegokolwiek.',
      button: 'Zaproś moich zawodników',
      note: 'Jeszcze nie chcesz nikogo zapraszać? W Twojej przestrzeni trenera czeka zawodnik demo, na którym wypróbujesz planowanie.',
      postscript:
        'PS Przechodzisz z innego narzędzia? Odpisz, podając jego nazwę, a podpowiem, jak przenieść plany.',
    },
  },
  NL: {
    title: 'Je account is klaar',
    preview:
      'Nog één stap voordat je trainingen verschijnen: koppel je horloge.',
    greeting: (name?: string) => (name ? `Hoi ${name},` : 'Hoi,'),
    body: 'Eerst: koppel je horloge of Strava. OpenAthlete haalt dan je geschiedenis op en berekent je trainingsbelasting, zonder dat je iets hoeft in te typen.',
    button: 'Horloge koppelen',
    providers:
      'Garmin, Polar, Suunto, COROS en Strava worden ondersteund. Het importeren duurt een paar minuten.',
    postscript:
      'PS Train je op dit moment voor een wedstrijd? Antwoord met de naam ervan, ik lees elke reactie.',
    coach: {
      title: 'Je coachomgeving staat klaar',
      preview: 'Eén stap voor je gaat plannen: je atleten uitnodigen.',
      body: 'Eerst dit: nodig je atleten uit. Stuur ze je link: ze maken gratis een account aan, koppelen hun horloge en hun activiteiten komen bij jou binnen zonder iets in te typen.',
      button: 'Mijn atleten uitnodigen',
      note: 'Nog niet klaar om uit te nodigen? In je coachomgeving wacht een demo-atleet om het plannen uit te proberen.',
      postscript:
        'PS Kom je van een andere tool? Antwoord met de naam, dan vertel ik hoe je je plannen meeneemt.',
    },
  },
} as const satisfies Record<EmailLanguage, unknown>;

/**
 * The first email, once onboarding told who the account is for: an athlete
 * connects a watch, a coach who does not train invites their athletes.
 */
export function buildWelcomeEmail({
  name,
  connections_url,
  invite_url,
  signature: signedBy,
  language = Language.FR,
}: {
  name?: string;
  connections_url: string;
  /** For a coach who does not train: where they invite their athletes */
  invite_url?: string;
  /** Who signs, on instances that write to their users in person */
  signature?: string;
  language?: EmailLanguage;
}) {
  const t = translations[language];
  const {
    title,
    preview,
    body,
    button: label,
    postscript,
  } = invite_url ? t.coach : t;
  return renderEmail({
    language,
    title,
    preview,
    blocks: [
      heading(title),
      paragraph(t.greeting(name)),
      paragraph(body),
      button({ href: invite_url ?? connections_url, label }),
      note(invite_url ? t.coach.note : t.providers),
      ...(signedBy ? [signature(signedBy), paragraph(postscript)] : []),
    ],
  });
}
