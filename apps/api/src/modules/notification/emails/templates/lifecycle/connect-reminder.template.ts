import { button, heading, note, paragraph, signature } from '../../core/blocks';
import { renderEmail } from '../../core/layout';
import { LifecycleEmail, LifecycleEmailProps, greeting } from './common';

const translations = {
  FR: {
    subject: "Votre montre n'est pas encore reliée",
    preview: 'Une minute, et vos séances arrivent toutes seules.',
    body: "Votre compte est prêt, mais aucune montre n'y est encore reliée. Sans elle, votre calendrier et votre charge d'entraînement restent vides.",
    how: 'Ça prend une minute : Paramètres, Connecteurs, puis votre marque.',
    // The reminder a coach sends by hand says who asks
    fromCoach: (coach: string) =>
      `${coach} vous suit sur OpenAthlete, mais aucune montre n'est encore reliée à votre compte. Sans elle, les séances que vous faites n'arrivent ni dans votre calendrier ni chez votre coach.`,
    button: 'Relier ma montre',
    fallback:
      'Pas de montre compatible ? Vous pouvez importer vos fichiers FIT ou GPX, ou planifier vos séances à la main.',
  },
  EN: {
    subject: "Your watch isn't connected yet",
    preview: 'One minute, and your sessions arrive on their own.',
    body: 'Your account is ready, but no watch is connected to it yet. Without one, your calendar and training load stay empty.',
    how: 'It takes a minute: Settings, Connectors, then your brand.',
    // The reminder a coach sends by hand says who asks
    fromCoach: (coach: string) =>
      `${coach} coaches you on OpenAthlete, but no watch is connected to your account yet. Without one, the sessions you do reach neither your calendar nor your coach.`,
    button: 'Connect my watch',
    fallback:
      'No compatible watch? You can import FIT or GPX files, or plan your sessions by hand.',
  },
  IT: {
    subject: 'Il tuo orologio non è ancora collegato',
    preview: 'Un minuto, e le tue sessioni arrivano da sole.',
    body: 'Il tuo account è pronto, ma nessun orologio è ancora collegato. Senza, il calendario e il carico di allenamento restano vuoti.',
    how: 'Ci vuole un minuto: Impostazioni, Connettori, poi la tua marca.',
    // The reminder a coach sends by hand says who asks
    fromCoach: (coach: string) =>
      `${coach} ti segue su OpenAthlete, ma nessun orologio è ancora collegato al tuo account. Senza, le sessioni che fai non arrivano né nel tuo calendario né al tuo coach.`,
    button: 'Collega il mio orologio',
    fallback:
      'Nessun orologio compatibile? Puoi importare file FIT o GPX, oppure pianificare le sessioni a mano.',
  },
  ES: {
    subject: 'Tu reloj aún no está conectado',
    preview: 'Un minuto y tus sesiones llegan solas.',
    body: 'Tu cuenta está lista, pero todavía no hay ningún reloj conectado. Sin él, tu calendario y tu carga de entrenamiento siguen vacíos.',
    how: 'Se tarda un minuto: Ajustes, Conexiones y luego tu marca.',
    // The reminder a coach sends by hand says who asks
    fromCoach: (coach: string) =>
      `${coach} te entrena en OpenAthlete, pero todavía no hay ningún reloj conectado a tu cuenta. Sin él, las sesiones que haces no llegan ni a tu calendario ni a tu entrenador.`,
    button: 'Conectar mi reloj',
    fallback:
      '¿No tienes un reloj compatible? Puedes importar archivos FIT o GPX, o planificar tus sesiones a mano.',
  },
  PT_BR: {
    subject: 'Seu relógio ainda não está conectado',
    preview: 'Um minuto, e seus treinos chegam sozinhos.',
    body: 'Sua conta está pronta, mas nenhum relógio está conectado ainda. Sem ele, seu calendário e sua carga de treino ficam vazios.',
    how: 'Leva um minuto: Configurações, Conectores e depois a sua marca.',
    // The reminder a coach sends by hand says who asks
    fromCoach: (coach: string) =>
      `${coach} acompanha você no OpenAthlete, mas nenhum relógio está conectado à sua conta ainda. Sem ele, os treinos que você faz não chegam nem ao seu calendário nem ao seu treinador.`,
    button: 'Conectar meu relógio',
    fallback:
      'Não tem um relógio compatível? Você pode importar arquivos FIT ou GPX, ou planejar seus treinos à mão.',
  },
  DE: {
    subject: 'Deine Uhr ist noch nicht verbunden',
    preview: 'Eine Minute, und deine Aktivitäten kommen von selbst.',
    body: 'Dein Konto ist bereit, aber noch ist keine Uhr verbunden. Ohne sie bleiben dein Kalender und deine Trainingsbelastung leer.',
    how: 'Das dauert eine Minute: Einstellungen, Verbindungen, dann deine Marke.',
    // The reminder a coach sends by hand says who asks
    fromCoach: (coach: string) =>
      `${coach} betreut dich auf OpenAthlete, aber mit deinem Konto ist noch keine Uhr verbunden. Ohne sie kommen deine absolvierten Einheiten weder in deinem Kalender noch bei deinem Coach an.`,
    button: 'Uhr verbinden',
    fallback:
      'Keine kompatible Uhr? Du kannst FIT- oder GPX-Dateien importieren oder deine Einheiten von Hand planen.',
  },
  PL: {
    subject: 'Twój zegarek nie jest jeszcze połączony',
    preview: 'Minuta i Twoje treningi będą trafiać tu same.',
    body: 'Twoje konto jest gotowe, ale nie połączono z nim jeszcze żadnego zegarka. Bez niego Twój kalendarz i obciążenie treningowe pozostaną puste.',
    how: 'To zajmie minutę: Ustawienia, Połączenia, a potem Twoja marka.',
    // The reminder a coach sends by hand says who asks
    fromCoach: (coach: string) =>
      `${coach} prowadzi Cię w OpenAthlete, ale z Twoim kontem nie połączono jeszcze żadnego zegarka. Bez niego wykonane przez Ciebie treningi nie trafiają ani do kalendarza, ani do trenera.`,
    button: 'Połącz zegarek',
    fallback:
      'Nie masz zgodnego zegarka? Możesz zaimportować pliki FIT lub GPX albo zaplanować treningi ręcznie.',
  },
  NL: {
    subject: 'Je horloge is nog niet gekoppeld',
    preview: 'Eén minuut, en je trainingen komen vanzelf binnen.',
    body: 'Je account is klaar, maar er is nog geen horloge aan gekoppeld. Zonder horloge blijven je agenda en je trainingsbelasting leeg.',
    how: 'Het kost een minuut: Instellingen, Koppelingen en dan je merk.',
    // The reminder a coach sends by hand says who asks
    fromCoach: (coach: string) =>
      `${coach} begeleidt je op OpenAthlete, maar er is nog geen horloge aan je account gekoppeld. Zonder horloge komen de trainingen die je doet niet in je kalender en niet bij je coach.`,
    button: 'Koppel mijn horloge',
    fallback:
      'Geen compatibel horloge? Je kunt FIT- of GPX-bestanden importeren of je trainingen met de hand plannen.',
  },
};

export function buildConnectReminderEmail(
  props: LifecycleEmailProps & { connectionsUrl: string; coachName?: string },
): LifecycleEmail {
  const t = translations[props.language];
  return {
    subject: t.subject,
    ...renderEmail({
      language: props.language,
      title: t.subject,
      preview: t.preview,
      footer: props.footer,
      blocks: [
        heading(t.subject),
        paragraph(greeting(props.language, props.name)),
        paragraph(props.coachName ? t.fromCoach(props.coachName) : t.body),
        paragraph(t.how),
        button({ href: props.connectionsUrl, label: t.button }),
        note(t.fallback),
        signature(props.signature),
      ],
    }),
  };
}
