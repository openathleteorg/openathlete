import { button, heading, paragraph, signature } from '../../core/blocks';
import { renderEmail } from '../../core/layout';
import { LifecycleEmail, LifecycleEmailProps, greeting } from './common';

const translations = {
  FR: {
    subject: 'Amener vos athlètes en 5 minutes',
    preview: 'Une colonne d’adresses ou un lien : à vous de choisir.',
    intro: 'Deux façons, au choix :',
    pasteTitle: 'Collez une colonne d’adresses.',
    pasteBody:
      'Copiée de votre tableur ou de votre ancien outil : chaque athlète reçoit une invitation par email.',
    linkTitle: 'Partagez votre lien d’invitation.',
    linkBody:
      'Dans votre groupe ou par message : un clic, et l’athlète rejoint votre espace.',
    button: 'Inviter mes athlètes',
    athlete:
      'Ce que reçoit l’athlète : une app gratuite, et vos séances directement sur sa montre Garmin, COROS ou Suunto.',
    help: 'Tout un effectif à amener d’un coup ? On peut le faire avec vous.',
    helpLink: 'Demander de l’aide',
  },
  EN: {
    subject: 'Bring your athletes in 5 minutes',
    preview: 'A column of addresses or a link: your choice.',
    intro: 'Two ways, whichever suits you:',
    pasteTitle: 'Paste a column of addresses.',
    pasteBody:
      'Copied from your spreadsheet or your old tool: each athlete gets an invitation by email.',
    linkTitle: 'Share your invitation link.',
    linkBody:
      'In your group chat or by message: one click, and the athlete joins your space.',
    button: 'Invite my athletes',
    athlete:
      'What the athlete gets: a free app, and your sessions straight on their Garmin, COROS or Suunto watch.',
    help: 'A whole team to bring at once? We can do it with you.',
    helpLink: 'Ask for help',
  },
  IT: {
    subject: 'Porta i tuoi atleti in 5 minuti',
    preview: 'Una colonna di indirizzi o un link: scegli tu.',
    intro: 'Due modi, a tua scelta:',
    pasteTitle: 'Incolla una colonna di indirizzi.',
    pasteBody:
      'Copiata dal tuo foglio di calcolo o dal tuo vecchio strumento: ogni atleta riceve un invito via email.',
    linkTitle: 'Condividi il tuo link di invito.',
    linkBody:
      'Nel tuo gruppo o per messaggio: un clic, e l’atleta entra nel tuo spazio.',
    button: 'Invita i miei atleti',
    athlete:
      'Cosa riceve l’atleta: un’app gratuita, e le tue sedute direttamente sul suo orologio Garmin, COROS o Suunto.',
    help: 'Un’intera squadra da portare in una volta? Possiamo farlo con te.',
    helpLink: 'Chiedi aiuto',
  },
  ES: {
    subject: 'Trae a tus atletas en 5 minutos',
    preview: 'Una columna de direcciones o un enlace: tú eliges.',
    intro: 'Dos formas, la que prefieras:',
    pasteTitle: 'Pega una columna de direcciones.',
    pasteBody:
      'Copiada de tu hoja de cálculo o de tu herramienta anterior: cada atleta recibe una invitación por correo.',
    linkTitle: 'Comparte tu enlace de invitación.',
    linkBody:
      'En tu grupo o por mensaje: un clic y el atleta se une a tu espacio.',
    button: 'Invitar a mis atletas',
    athlete:
      'Lo que recibe el atleta: una app gratuita, y tus sesiones directamente en su reloj Garmin, COROS o Suunto.',
    help: '¿Todo un equipo que traer de una vez? Podemos hacerlo contigo.',
    helpLink: 'Pedir ayuda',
  },
  PT_BR: {
    subject: 'Traga seus atletas em 5 minutos',
    preview: 'Uma coluna de endereços ou um link: você escolhe.',
    intro: 'Dois jeitos, o que for melhor para você:',
    pasteTitle: 'Cole uma coluna de endereços.',
    pasteBody:
      'Copiada da sua planilha ou da sua ferramenta antiga: cada atleta recebe um convite por e-mail.',
    linkTitle: 'Compartilhe seu link de convite.',
    linkBody:
      'No seu grupo ou por mensagem: um clique, e o atleta entra no seu espaço.',
    button: 'Convidar meus atletas',
    athlete:
      'O que o atleta recebe: um app gratuito, e seus treinos direto no relógio Garmin, COROS ou Suunto dele.',
    help: 'Uma equipe inteira para trazer de uma vez? Podemos fazer isso com você.',
    helpLink: 'Pedir ajuda',
  },
  DE: {
    subject: 'Deine Athleten in 5 Minuten dabei',
    preview: 'Eine Spalte Adressen oder ein Link: du hast die Wahl.',
    intro: 'Zwei Wege, ganz wie du willst:',
    pasteTitle: 'Füge eine Spalte Adressen ein.',
    pasteBody:
      'Aus deiner Tabelle oder deinem alten Tool kopiert: Jeder Athlet bekommt eine Einladung per E-Mail.',
    linkTitle: 'Teile deinen Einladungslink.',
    linkBody:
      'In deiner Gruppe oder per Nachricht: ein Klick, und der Athlet ist in deinem Bereich.',
    button: 'Meine Athleten einladen',
    athlete:
      'Was der Athlet bekommt: eine kostenlose App, und deine Einheiten direkt auf seiner Garmin-, COROS- oder Suunto-Uhr.',
    help: 'Ein ganzes Team auf einmal? Wir können das mit dir machen.',
    helpLink: 'Um Hilfe bitten',
  },
  PL: {
    subject: 'Zawodnicy na pokładzie w 5 minut',
    preview: 'Kolumna adresów albo link: wybierz, co wolisz.',
    intro: 'Dwa sposoby, do wyboru:',
    pasteTitle: 'Wklej kolumnę adresów.',
    pasteBody:
      'Skopiowaną z arkusza albo ze starego narzędzia: każdy zawodnik dostaje zaproszenie e-mailem.',
    linkTitle: 'Udostępnij swój link z zaproszeniem.',
    linkBody:
      'W grupie albo w wiadomości: jedno kliknięcie i zawodnik dołącza do Twojej przestrzeni.',
    button: 'Zaproś moich zawodników',
    athlete:
      'Co dostaje zawodnik: darmową aplikację i Twoje treningi prosto na zegarku Garmin, COROS lub Suunto.',
    help: 'Cały zespół do przeniesienia naraz? Możemy zrobić to z Tobą.',
    helpLink: 'Poproś o pomoc',
  },
  NL: {
    subject: 'Je atleten erbij in 5 minuten',
    preview: 'Een kolom adressen of een link: jij kiest.',
    intro: 'Twee manieren, net wat je wilt:',
    pasteTitle: 'Plak een kolom adressen.',
    pasteBody:
      'Gekopieerd uit je spreadsheet of je oude tool: elke atleet krijgt een uitnodiging per e-mail.',
    linkTitle: 'Deel je uitnodigingslink.',
    linkBody:
      'In je groep of per bericht: één klik, en de atleet zit in je omgeving.',
    button: 'Mijn atleten uitnodigen',
    athlete:
      'Wat de atleet krijgt: een gratis app, en je trainingen rechtstreeks op zijn Garmin-, COROS- of Suunto-horloge.',
    help: 'Een heel team in één keer overzetten? We kunnen het samen met je doen.',
    helpLink: 'Hulp vragen',
  },
};

/** Day 3 of a coach without athletes: how to bring them in */
export function buildCoachInviteEmail(
  props: LifecycleEmailProps & {
    /** Offer the team's help with the move */
    help: boolean;
    inviteUrl: string;
    helpUrl: string;
  },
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
        paragraph(t.intro),
        paragraph({ strong: t.pasteTitle }, ` ${t.pasteBody}`),
        paragraph({ strong: t.linkTitle }, ` ${t.linkBody}`),
        button({ href: props.inviteUrl, label: t.button }),
        paragraph(t.athlete),
        ...(props.help
          ? [
              paragraph(`${t.help} `, {
                href: props.helpUrl,
                label: t.helpLink,
              }),
            ]
          : []),
        signature(props.signature),
      ],
    }),
  };
}
