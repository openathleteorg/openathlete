import { EmailLanguage } from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';

import { button, heading, note, paragraph } from '../core/blocks';
import { renderEmail } from '../core/layout';

interface Texts {
  title: (coach: string) => string;
  body: (coach: string) => string;
  /** That it stays refused otherwise, and is theirs to change */
  choice: string;
  buttonLabel: string;
  note: string;
}

/**
 * To an athlete whose coach wants to use an AI assistant with their data. It
 * says what the assistant could do, and that saying nothing means no.
 */
const translations: Record<EmailLanguage, Texts> = {
  FR: {
    title: (coach) => `${coach} demande votre accord`,
    body: (coach) =>
      `${coach} souhaite utiliser un assistant IA, comme Claude ou ChatGPT, avec vos données d'entraînement. Cet assistant pourrait alors lire et modifier ce que votre coach peut lire et modifier dans OpenAthlete.`,
    choice:
      "Sans votre accord, il ne voit rien de vos données. Vous décidez, et vous pouvez changer d'avis à tout moment.",
    buttonLabel: 'Choisir dans mes réglages',
    note: "Si vous ne souhaitez pas donner votre accord, vous n'avez rien à faire : votre coach vous suit comme avant.",
  },
  EN: {
    title: (coach) => `${coach} asks for your permission`,
    body: (coach) =>
      `${coach} would like to use an AI assistant, such as Claude or ChatGPT, with your training data. That assistant could then read and change what your coach can in OpenAthlete.`,
    choice:
      'Without your permission, it sees none of your data. It is your choice, and you can change your mind at any time.',
    buttonLabel: 'Choose in my settings',
    note: 'If you would rather not allow it, there is nothing to do: your coach follows you as before.',
  },
  IT: {
    title: (coach) => `${coach} chiede il tuo consenso`,
    body: (coach) =>
      `${coach} vorrebbe usare un assistente IA, come Claude o ChatGPT, con i tuoi dati di allenamento. L'assistente potrebbe allora leggere e modificare ciò che il tuo coach può leggere e modificare in OpenAthlete.`,
    choice:
      'Senza il tuo consenso non vede nessuno dei tuoi dati. Decidi tu, e puoi cambiare idea in qualsiasi momento.',
    buttonLabel: 'Scegli nelle impostazioni',
    note: 'Se preferisci non dare il consenso, non devi fare nulla: il tuo coach ti segue come prima.',
  },
  ES: {
    title: (coach) => `${coach} te pide permiso`,
    body: (coach) =>
      `${coach} quiere usar un asistente de IA, como Claude o ChatGPT, con tus datos de entrenamiento. Ese asistente podría leer y modificar lo mismo que tu entrenador en OpenAthlete.`,
    choice:
      'Sin tu permiso no ve ninguno de tus datos. Tú decides, y puedes cambiar de opinión en cualquier momento.',
    buttonLabel: 'Elegir en mis ajustes',
    note: 'Si prefieres no permitirlo, no tienes que hacer nada: tu entrenador te sigue como antes.',
  },
  PT_BR: {
    title: (coach) => `${coach} pede sua permissão`,
    body: (coach) =>
      `${coach} gostaria de usar um assistente de IA, como Claude ou ChatGPT, com seus dados de treino. Esse assistente poderia ler e alterar o mesmo que seu treinador no OpenAthlete.`,
    choice:
      'Sem a sua permissão, ele não vê nenhum dos seus dados. A decisão é sua, e você pode mudar de ideia a qualquer momento.',
    buttonLabel: 'Escolher nas configurações',
    note: 'Se preferir não permitir, não é preciso fazer nada: seu treinador acompanha você como antes.',
  },
  DE: {
    title: (coach) => `${coach} bittet um deine Zustimmung`,
    body: (coach) =>
      `${coach} möchte einen KI-Assistenten wie Claude oder ChatGPT mit deinen Trainingsdaten nutzen. Der Assistent könnte dann lesen und ändern, was dein Coach in OpenAthlete lesen und ändern kann.`,
    choice:
      'Ohne deine Zustimmung sieht er nichts von deinen Daten. Du entscheidest und kannst deine Meinung jederzeit ändern.',
    buttonLabel: 'In den Einstellungen wählen',
    note: 'Wenn du das nicht möchtest, musst du nichts tun: Dein Coach betreut dich wie bisher.',
  },
  PL: {
    title: (coach) => `${coach} prosi o Twoją zgodę`,
    body: (coach) =>
      `${coach} chce używać asystenta AI, takiego jak Claude lub ChatGPT, z Twoimi danymi treningowymi. Asystent mógłby wtedy odczytywać i zmieniać to samo co Twój trener w OpenAthlete.`,
    choice:
      'Bez Twojej zgody nie widzi żadnych Twoich danych. Decyzja należy do Ciebie i możesz ją zmienić w każdej chwili.',
    buttonLabel: 'Wybierz w ustawieniach',
    note: 'Jeśli nie chcesz się zgodzić, nie musisz nic robić: trener prowadzi Cię tak jak dotąd.',
  },
  NL: {
    title: (coach) => `${coach} vraagt je toestemming`,
    body: (coach) =>
      `${coach} wil een AI-assistent, zoals Claude of ChatGPT, gebruiken met je trainingsgegevens. Die assistent kan dan lezen en wijzigen wat je coach in OpenAthlete kan lezen en wijzigen.`,
    choice:
      'Zonder je toestemming ziet de assistent niets van je gegevens. Jij beslist, en je kunt altijd van gedachten veranderen.',
    buttonLabel: 'Kiezen in mijn instellingen',
    note: 'Wil je dit liever niet, dan hoef je niets te doen: je coach begeleidt je zoals voorheen.',
  },
};

export function buildAiAccessRequestEmail({
  coachName,
  url,
  language = Language.FR,
}: {
  coachName: string;
  /** The athlete's settings, where each coach has a switch */
  url: string;
  language?: EmailLanguage;
}) {
  const t = translations[language];
  const title = t.title(coachName);
  return renderEmail({
    language,
    title,
    preview: title,
    blocks: [
      heading(title),
      paragraph(t.body(coachName)),
      paragraph(t.choice),
      button({ href: url, label: t.buttonLabel }),
      note(t.note),
    ],
  });
}
