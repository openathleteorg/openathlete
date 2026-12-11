import type { CoachCurrentTool } from '@openathlete/database';

import type { CoachEmailOptions } from '../../../lifecycle/next-lifecycle-email';
import { heading, paragraph, signature } from '../../core/blocks';
import { renderEmail } from '../../core/layout';
import { LifecycleEmail, LifecycleEmailProps, greeting } from './common';

/** Brand names stay as they are in every language */
const TOOL_NAMES: Partial<Record<CoachCurrentTool, string>> = {
  TRAININGPEAKS: 'TrainingPeaks',
  INTERVALS_ICU: 'intervals.icu',
  NOLIO: 'Nolio',
  FINAL_SURGE: 'Final Surge',
};

/** Tools whose plans and library the import reads from their export */
const FULL_IMPORT: CoachCurrentTool[] = ['TRAININGPEAKS', 'INTERVALS_ICU'];

type Translation = {
  subject: string;
  preview: string;
  intro: string;
  inviteTitle: string;
  inviteBody: string;
  inviteLink: string;
  importTitle: string;
  importBody: string;
  importLink: string;
  helpTitle: string;
  helpBody: string;
  helpLink: string;
  /** For a coach with a team, before the three ways */
  teamFull: (tool: string) => string;
  teamFiles: (tool: string) => string;
  teamOther: string;
  promise: string;
  computer: (host: string) => string;
};

const translations: Record<LifecycleEmailProps['language'], Translation> = {
  FR: {
    subject: 'Votre espace coach',
    preview: 'Comment démarrer, et rien à craindre pour vos athlètes.',
    intro: 'Votre espace coach est prêt. Pour démarrer :',
    inviteTitle: 'Inviter vos athlètes.',
    inviteBody: 'Collez leurs adresses, ou partagez votre lien d’invitation.',
    inviteLink: 'Inviter mes athlètes',
    importTitle: 'Importer votre outil actuel.',
    importBody:
      'Plans, bibliothèque et métriques depuis TrainingPeaks ou intervals.icu, et les séances exportées en fichiers (.zwo, .fit, .erg, .mrc) depuis les autres outils.',
    importLink: 'Ouvrir l’import',
    helpTitle: 'Être accompagné.',
    helpBody: 'Quelqu’un de l’équipe fait la migration avec vous.',
    helpLink: 'Demander de l’aide',
    teamFull: (tool) =>
      `Vous venez de ${tool} : vos plans et votre bibliothèque s’importent, et on peut le faire avec vous.`,
    teamFiles: (tool) =>
      `Vous venez de ${tool} : les séances que vous en exportez en fichiers s’importent dans votre bibliothèque, et on peut faire le reste avec vous.`,
    teamOther:
      'Vous changez d’outil avec tout un effectif : on peut faire la migration avec vous.',
    promise:
      'Pour vos athlètes, rien à craindre : ils ne paient rien, gardent leur historique, et personne n’est déconnecté si vous arrêtez.',
    computer: (host) =>
      `Planifier pour vos athlètes est plus confortable sur ordinateur : retrouvez votre espace sur ${host}.`,
  },
  EN: {
    subject: 'Your coach space',
    preview: 'How to start, and nothing for your athletes to worry about.',
    intro: 'Your coach space is ready. To start:',
    inviteTitle: 'Invite your athletes.',
    inviteBody: 'Paste their addresses, or share your invitation link.',
    inviteLink: 'Invite my athletes',
    importTitle: 'Import your current tool.',
    importBody:
      'Plans, library and metrics from TrainingPeaks or intervals.icu, and the sessions other tools export as files (.zwo, .fit, .erg, .mrc).',
    importLink: 'Open the import',
    helpTitle: 'Get help.',
    helpBody: 'Someone from the team does the move with you.',
    helpLink: 'Ask for help',
    teamFull: (tool) =>
      `You're coming from ${tool}: your plans and library can be imported, and we can do it with you.`,
    teamFiles: (tool) =>
      `You're coming from ${tool}: the sessions you export from it as files go into your library, and we can do the rest with you.`,
    teamOther:
      "You're changing tools with a whole team: we can do the move with you.",
    promise:
      'Nothing to worry about for your athletes: they pay nothing, keep their history, and nobody is cut off if you stop.',
    computer: (host) =>
      `Planning for your athletes is more comfortable on a computer: your space is at ${host}.`,
  },
  IT: {
    subject: 'Il tuo spazio coach',
    preview: 'Come iniziare, e niente da temere per i tuoi atleti.',
    intro: 'Il tuo spazio coach è pronto. Per iniziare:',
    inviteTitle: 'Invita i tuoi atleti.',
    inviteBody: 'Incolla i loro indirizzi, o condividi il tuo link di invito.',
    inviteLink: 'Invita i miei atleti',
    importTitle: 'Importa il tuo strumento attuale.',
    importBody:
      'Piani, libreria e metriche da TrainingPeaks o intervals.icu, e le sedute esportate in file (.zwo, .fit, .erg, .mrc) dagli altri strumenti.',
    importLink: 'Apri l’importazione',
    helpTitle: 'Farti accompagnare.',
    helpBody: 'Qualcuno del team fa il trasferimento con te.',
    helpLink: 'Chiedi aiuto',
    teamFull: (tool) =>
      `Arrivi da ${tool}: i tuoi piani e la tua libreria si importano, e possiamo farlo con te.`,
    teamFiles: (tool) =>
      `Arrivi da ${tool}: le sedute che esporti in file finiscono nella tua libreria, e il resto possiamo farlo con te.`,
    teamOther:
      'Cambi strumento con un’intera squadra: possiamo fare il trasferimento con te.',
    promise:
      'Per i tuoi atleti niente da temere: non pagano nulla, mantengono il loro storico e nessuno viene scollegato se smetti.',
    computer: (host) =>
      `Pianificare per i tuoi atleti è più comodo da computer: trovi il tuo spazio su ${host}.`,
  },
  ES: {
    subject: 'Tu espacio de entrenador',
    preview: 'Cómo empezar, y nada que temer para tus atletas.',
    intro: 'Tu espacio de entrenador está listo. Para empezar:',
    inviteTitle: 'Invita a tus atletas.',
    inviteBody: 'Pega sus direcciones o comparte tu enlace de invitación.',
    inviteLink: 'Invitar a mis atletas',
    importTitle: 'Importa tu herramienta actual.',
    importBody:
      'Planes, biblioteca y métricas desde TrainingPeaks o intervals.icu, y las sesiones exportadas en archivos (.zwo, .fit, .erg, .mrc) desde las demás herramientas.',
    importLink: 'Abrir la importación',
    helpTitle: 'Que te acompañemos.',
    helpBody: 'Alguien del equipo hace la migración contigo.',
    helpLink: 'Pedir ayuda',
    teamFull: (tool) =>
      `Vienes de ${tool}: tus planes y tu biblioteca se importan, y podemos hacerlo contigo.`,
    teamFiles: (tool) =>
      `Vienes de ${tool}: las sesiones que exportas en archivos van a tu biblioteca, y el resto podemos hacerlo contigo.`,
    teamOther:
      'Cambias de herramienta con todo un equipo: podemos hacer la migración contigo.',
    promise:
      'Nada que temer para tus atletas: no pagan nada, conservan su historial y nadie queda desconectado si lo dejas.',
    computer: (host) =>
      `Planificar para tus atletas es más cómodo en un ordenador: tu espacio está en ${host}.`,
  },
  PT_BR: {
    subject: 'Seu espaço de treinador',
    preview: 'Como começar, e nada a temer para seus atletas.',
    intro: 'Seu espaço de treinador está pronto. Para começar:',
    inviteTitle: 'Convide seus atletas.',
    inviteBody: 'Cole os endereços deles ou compartilhe seu link de convite.',
    inviteLink: 'Convidar meus atletas',
    importTitle: 'Importe sua ferramenta atual.',
    importBody:
      'Planos, biblioteca e métricas do TrainingPeaks ou do intervals.icu, e os treinos exportados em arquivos (.zwo, .fit, .erg, .mrc) das outras ferramentas.',
    importLink: 'Abrir a importação',
    helpTitle: 'Ter ajuda.',
    helpBody: 'Alguém da equipe faz a migração com você.',
    helpLink: 'Pedir ajuda',
    teamFull: (tool) =>
      `Você vem do ${tool}: seus planos e sua biblioteca podem ser importados, e podemos fazer isso com você.`,
    teamFiles: (tool) =>
      `Você vem do ${tool}: os treinos que você exporta em arquivos vão para a sua biblioteca, e o resto podemos fazer com você.`,
    teamOther:
      'Você vai trocar de ferramenta com uma equipe inteira: podemos fazer a migração com você.',
    promise:
      'Nada a temer para seus atletas: eles não pagam nada, mantêm o histórico e ninguém é desconectado se você parar.',
    computer: (host) =>
      `Planejar para seus atletas é mais confortável no computador: seu espaço está em ${host}.`,
  },
  DE: {
    subject: 'Dein Coach-Bereich',
    preview: 'Wie du loslegst, und nichts zu befürchten für deine Athleten.',
    intro: 'Dein Coach-Bereich ist bereit. So legst du los:',
    inviteTitle: 'Lade deine Athleten ein.',
    inviteBody: 'Füge ihre Adressen ein oder teile deinen Einladungslink.',
    inviteLink: 'Meine Athleten einladen',
    importTitle: 'Importiere dein bisheriges Tool.',
    importBody:
      'Pläne, Bibliothek und Werte aus TrainingPeaks oder intervals.icu, und die Einheiten, die andere Tools als Dateien exportieren (.zwo, .fit, .erg, .mrc).',
    importLink: 'Import öffnen',
    helpTitle: 'Lass dich begleiten.',
    helpBody: 'Jemand aus dem Team macht den Umzug mit dir.',
    helpLink: 'Um Hilfe bitten',
    teamFull: (tool) =>
      `Du kommst von ${tool}: Deine Pläne und deine Bibliothek lassen sich importieren, und wir können das mit dir machen.`,
    teamFiles: (tool) =>
      `Du kommst von ${tool}: Die Einheiten, die du dort als Dateien exportierst, landen in deiner Bibliothek, und den Rest können wir mit dir machen.`,
    teamOther:
      'Du wechselst das Tool mit einem ganzen Team: Wir können den Umzug mit dir machen.',
    promise:
      'Für deine Athleten nichts zu befürchten: Sie zahlen nichts, behalten ihren Verlauf, und niemand wird getrennt, wenn du aufhörst.',
    computer: (host) =>
      `Für deine Athleten zu planen geht am Computer bequemer: Dein Bereich ist unter ${host}.`,
  },
  PL: {
    subject: 'Twoja przestrzeń trenera',
    preview: 'Jak zacząć i dlaczego Twoi zawodnicy nic nie ryzykują.',
    intro: 'Twoja przestrzeń trenera jest gotowa. Na start:',
    inviteTitle: 'Zaproś zawodników.',
    inviteBody: 'Wklej ich adresy albo udostępnij swój link z zaproszeniem.',
    inviteLink: 'Zaproś moich zawodników',
    importTitle: 'Zaimportuj obecne narzędzie.',
    importBody:
      'Plany, bibliotekę i pomiary z TrainingPeaks lub intervals.icu, a także treningi wyeksportowane do plików (.zwo, .fit, .erg, .mrc) z innych narzędzi.',
    importLink: 'Otwórz import',
    helpTitle: 'Skorzystaj z pomocy.',
    helpBody: 'Ktoś z zespołu przeprowadzi przeniesienie razem z Tobą.',
    helpLink: 'Poproś o pomoc',
    teamFull: (tool) =>
      `Przychodzisz z ${tool}: Twoje plany i bibliotekę można zaimportować, a my możemy zrobić to z Tobą.`,
    teamFiles: (tool) =>
      `Przychodzisz z ${tool}: treningi, które eksportujesz stamtąd do plików, trafiają do Twojej biblioteki, a resztę możemy zrobić z Tobą.`,
    teamOther:
      'Zmieniasz narzędzie z całym zespołem: możemy przeprowadzić przeniesienie razem z Tobą.',
    promise:
      'Twoi zawodnicy nic nie ryzykują: nic nie płacą, zachowują swoją historię i nikt nie zostaje odłączony, jeśli przestaniesz.',
    computer: (host) =>
      `Planowanie dla zawodników jest wygodniejsze na komputerze: Twoja przestrzeń jest pod adresem ${host}.`,
  },
  NL: {
    subject: 'Je coachomgeving',
    preview: 'Hoe je begint, en niets te vrezen voor je atleten.',
    intro: 'Je coachomgeving is klaar. Zo begin je:',
    inviteTitle: 'Nodig je atleten uit.',
    inviteBody: 'Plak hun adressen, of deel je uitnodigingslink.',
    inviteLink: 'Mijn atleten uitnodigen',
    importTitle: 'Importeer je huidige tool.',
    importBody:
      'Schema’s, bibliotheek en metingen uit TrainingPeaks of intervals.icu, en de trainingen die andere tools als bestanden exporteren (.zwo, .fit, .erg, .mrc).',
    importLink: 'Import openen',
    helpTitle: 'Laat je begeleiden.',
    helpBody: 'Iemand van het team doet de overstap samen met je.',
    helpLink: 'Hulp vragen',
    teamFull: (tool) =>
      `Je komt van ${tool}: je schema’s en je bibliotheek zijn te importeren, en we kunnen het samen met je doen.`,
    teamFiles: (tool) =>
      `Je komt van ${tool}: de trainingen die je daar als bestanden exporteert, komen in je bibliotheek, en de rest kunnen we samen met je doen.`,
    teamOther:
      'Je stapt met een heel team over: we kunnen de overstap samen met je doen.',
    promise:
      'Niets te vrezen voor je atleten: ze betalen niets, houden hun geschiedenis, en niemand wordt losgekoppeld als je stopt.',
    computer: (host) =>
      `Plannen voor je atleten gaat prettiger op een computer: je omgeving staat op ${host}.`,
  },
};

/** The sentence for a coach with a team, true to what their tool exports */
function teamSentence(t: Translation, tool: CoachCurrentTool | null) {
  const name = tool ? TOOL_NAMES[tool] : undefined;
  if (!tool || !name) return t.teamOther;
  return FULL_IMPORT.includes(tool) ? t.teamFull(name) : t.teamFiles(name);
}

/** Day 1 of a coach without athletes: three ways in, and the guarantees */
export function buildCoachStartEmail(
  props: LifecycleEmailProps & {
    options: CoachEmailOptions;
    tool: CoachCurrentTool | null;
    inviteUrl: string;
    importUrl: string;
    helpUrl: string;
    appUrl: string;
  },
): LifecycleEmail {
  const t = translations[props.language];
  const { options } = props;
  const host = new URL(props.appUrl).host;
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
        ...(options.team
          ? [
              paragraph({ strong: teamSentence(t, props.tool) }, ' ', {
                href: props.helpUrl,
                label: t.helpLink,
              }),
            ]
          : []),
        paragraph(t.intro),
        paragraph({ strong: t.inviteTitle }, ` ${t.inviteBody} `, {
          href: props.inviteUrl,
          label: t.inviteLink,
        }),
        paragraph({ strong: t.importTitle }, ` ${t.importBody} `, {
          href: props.importUrl,
          label: t.importLink,
        }),
        ...(options.help
          ? [
              paragraph({ strong: t.helpTitle }, ` ${t.helpBody} `, {
                href: props.helpUrl,
                label: t.helpLink,
              }),
            ]
          : []),
        paragraph(t.promise),
        ...(options.computer ? [paragraph(t.computer(host))] : []),
        signature(props.signature),
      ],
    }),
  };
}
