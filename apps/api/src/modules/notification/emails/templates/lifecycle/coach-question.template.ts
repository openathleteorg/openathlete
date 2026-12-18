import { paragraph, signature } from '../../core/blocks';
import { renderEmail } from '../../core/layout';
import { LifecycleEmail, LifecycleEmailProps, greeting } from './common';

// Written as a person writes, without layout: it asks for a reply, and goes
// out only where someone reads them (MIGRATION_HELP_NOTIFY_EMAIL)
const translations = {
  FR: {
    subject: 'Qu’est-ce qui vous retient ?',
    preview: 'Une ligne en réponse me suffit.',
    body: 'Votre espace coach est ouvert depuis une semaine, mais aucun athlète ne l’a encore rejoint. Je me demande ce qui vous retient.',
    ask: 'Un outil difficile à quitter, une fonction qui manque, un doute sur ce que ça change pour vos athlètes ? Répondez simplement à cet email : je lis chaque réponse.',
    help: 'Et si c’est la migration qui bloque, on peut la faire avec vous : vous envoyez votre export, on prépare votre bibliothèque et les invitations.',
    helpLink: 'Demander de l’aide',
  },
  EN: {
    subject: 'What’s holding you back?',
    preview: 'One line in reply is plenty.',
    body: 'Your coach space has been open for a week, but no athlete has joined it yet. I’m wondering what’s holding you back.',
    ask: 'A tool that’s hard to leave, a missing feature, a doubt about what it changes for your athletes? Just reply to this email: I read every reply.',
    help: 'And if the move is what’s in the way, we can do it with you: you send your export, we prepare your library and the invitations.',
    helpLink: 'Ask for help',
  },
  IT: {
    subject: 'Cosa ti trattiene?',
    preview: 'Mi basta una riga di risposta.',
    body: 'Il tuo spazio coach è aperto da una settimana, ma nessun atleta lo ha ancora raggiunto. Mi chiedo cosa ti trattenga.',
    ask: 'Uno strumento difficile da lasciare, una funzione che manca, un dubbio su cosa cambia per i tuoi atleti? Rispondi semplicemente a questa email: leggo ogni risposta.',
    help: 'E se è il trasferimento a bloccarti, possiamo farlo con te: ci mandi la tua esportazione, prepariamo la tua libreria e gli inviti.',
    helpLink: 'Chiedi aiuto',
  },
  ES: {
    subject: '¿Qué te frena?',
    preview: 'Me basta con una línea de respuesta.',
    body: 'Tu espacio de entrenador lleva una semana abierto, pero ningún atleta se ha unido todavía. Me pregunto qué te frena.',
    ask: '¿Una herramienta difícil de dejar, una función que falta, una duda sobre lo que cambia para tus atletas? Responde a este correo: leo todas las respuestas.',
    help: 'Y si lo que frena es la migración, podemos hacerla contigo: nos envías tu exportación y preparamos tu biblioteca y las invitaciones.',
    helpLink: 'Pedir ayuda',
  },
  PT_BR: {
    subject: 'O que está te segurando?',
    preview: 'Uma linha de resposta já basta.',
    body: 'Seu espaço de treinador está aberto há uma semana, mas nenhum atleta entrou ainda. Fiquei pensando no que está te segurando.',
    ask: 'Uma ferramenta difícil de largar, uma função que falta, uma dúvida sobre o que muda para seus atletas? É só responder a este e-mail: eu leio todas as respostas.',
    help: 'E se o que trava é a migração, podemos fazer com você: você envia sua exportação, nós preparamos sua biblioteca e os convites.',
    helpLink: 'Pedir ajuda',
  },
  DE: {
    subject: 'Was hält dich zurück?',
    preview: 'Eine Zeile als Antwort reicht völlig.',
    body: 'Dein Coach-Bereich ist seit einer Woche offen, aber noch kein Athlet ist dazugekommen. Ich frage mich, was dich zurückhält.',
    ask: 'Ein Tool, das schwer zu verlassen ist, eine fehlende Funktion, ein Zweifel, was sich für deine Athleten ändert? Antworte einfach auf diese E-Mail: Ich lese jede Antwort.',
    help: 'Und wenn es am Umzug hakt, machen wir ihn mit dir: Du schickst deinen Export, wir bereiten deine Bibliothek und die Einladungen vor.',
    helpLink: 'Um Hilfe bitten',
  },
  PL: {
    subject: 'Co Cię powstrzymuje?',
    preview: 'Wystarczy mi jedna linijka odpowiedzi.',
    body: 'Twoja przestrzeń trenera jest otwarta od tygodnia, ale żaden zawodnik jeszcze do niej nie dołączył. Zastanawiam się, co Cię powstrzymuje.',
    ask: 'Narzędzie, z którym trudno się rozstać, brakująca funkcja, wątpliwość, co to zmienia dla Twoich zawodników? Po prostu odpowiedz na tę wiadomość: czytam każdą odpowiedź.',
    help: 'A jeśli przeszkodą jest przeniesienie, możemy zrobić je z Tobą: wysyłasz eksport, a my przygotowujemy Twoją bibliotekę i zaproszenia.',
    helpLink: 'Poproś o pomoc',
  },
  NL: {
    subject: 'Wat houdt je tegen?',
    preview: 'Eén regel als antwoord is genoeg.',
    body: 'Je coachomgeving staat al een week open, maar nog geen enkele atleet heeft zich aangesloten. Ik vraag me af wat je tegenhoudt.',
    ask: 'Een tool die moeilijk los te laten is, een functie die ontbreekt, twijfel over wat het voor je atleten verandert? Beantwoord gewoon deze e-mail: ik lees elk antwoord.',
    help: 'En als de overstap het probleem is, doen we die samen met je: jij stuurt je export, wij zetten je bibliotheek en de uitnodigingen klaar.',
    helpLink: 'Hulp vragen',
  },
};

/** Day 7 of a coach without athletes: an open question, answered by reply */
export function buildCoachQuestionEmail(
  props: LifecycleEmailProps & {
    /** Offer the team's help with the move */
    help: boolean;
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
      variant: 'letter',
      blocks: [
        paragraph(greeting(props.language, props.name)),
        paragraph(t.body),
        paragraph(t.ask),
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
