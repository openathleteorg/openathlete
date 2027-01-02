import { EmailLanguage } from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';

import { button, heading, note, paragraph, quotes } from '../core/blocks';
import { renderEmail } from '../core/layout';

const translations = {
  ES: {
    subject: 'Nuevos mensajes en tu bandeja de entrada de OpenAthlete',
    title: 'Nuevos mensajes en tu bandeja de entrada',
    preview: (count: number) =>
      count > 1
        ? `${count} mensajes nuevos en una conversación`
        : 'Nuevo mensaje en una conversación',
    intro: (threadTitle?: string | null) =>
      threadTitle
        ? `Has recibido nuevos mensajes en la conversación «${threadTitle}» de OpenAthlete.`
        : 'Has recibido nuevos mensajes en una de tus conversaciones de OpenAthlete.',
    several: (count: number, threads: number) =>
      `Has recibido ${count} mensajes nuevos en ${threads} conversaciones de OpenAthlete.`,
    openInbox: 'Abrir bandeja de entrada',
    footerNote:
      'Hemos agrupado estos mensajes para evitar enviarte un correo por cada uno.',
    from: (senderName: string, time: string) => `De ${senderName} — ${time}`,
  },
  FR: {
    subject: 'Nouveaux messages dans votre messagerie OpenAthlete',
    title: 'Nouveaux messages dans votre messagerie',
    preview: (count: number) =>
      count > 1
        ? `${count} nouveaux messages dans une conversation`
        : 'Nouveau message dans une conversation',
    intro: (threadTitle?: string | null) =>
      threadTitle
        ? `Vous avez reçu de nouveaux messages dans la conversation « ${threadTitle} » sur OpenAthlete.`
        : 'Vous avez reçu de nouveaux messages dans une de vos conversations sur OpenAthlete.',
    several: (count: number, threads: number) =>
      `Vous avez reçu ${count} nouveaux messages dans ${threads} conversations sur OpenAthlete.`,
    openInbox: 'Ouvrir la messagerie',
    footerNote:
      'Ces messages ont été regroupés pour éviter de vous envoyer un email à chaque nouveau message.',
    from: (senderName: string, time: string) => `De ${senderName} — ${time}`,
  },
  EN: {
    subject: 'New messages in your OpenAthlete inbox',
    title: 'New messages in your inbox',
    preview: (count: number) =>
      count > 1
        ? `${count} new messages in a conversation`
        : 'New message in a conversation',
    intro: (threadTitle?: string | null) =>
      threadTitle
        ? `You received new messages in the “${threadTitle}” conversation on OpenAthlete.`
        : 'You received new messages in one of your conversations on OpenAthlete.',
    several: (count: number, threads: number) =>
      `You received ${count} new messages in ${threads} conversations on OpenAthlete.`,
    openInbox: 'Open inbox',
    footerNote:
      'These messages were grouped so you do not receive an email for every single message.',
    from: (senderName: string, time: string) => `From ${senderName} — ${time}`,
  },
  IT: {
    subject: 'Nuovi messaggi nella tua casella OpenAthlete',
    title: 'Nuovi messaggi nella tua casella',
    preview: (count: number) =>
      count > 1
        ? `${count} nuovi messaggi in una conversazione`
        : 'Nuovo messaggio in una conversazione',
    intro: (threadTitle?: string | null) =>
      threadTitle
        ? `Hai ricevuto nuovi messaggi nella conversazione “${threadTitle}” su OpenAthlete.`
        : 'Hai ricevuto nuovi messaggi in una delle tue conversazioni su OpenAthlete.',
    several: (count: number, threads: number) =>
      `Hai ricevuto ${count} nuovi messaggi in ${threads} conversazioni su OpenAthlete.`,
    openInbox: 'Apri la casella',
    footerNote:
      'Questi messaggi sono stati raggruppati per evitare di inviarti una email per ogni singolo messaggio.',
    from: (senderName: string, time: string) => `Da ${senderName} — ${time}`,
  },
  PT_BR: {
    subject: 'Novas mensagens na sua caixa de entrada do OpenAthlete',
    title: 'Novas mensagens na sua caixa de entrada',
    preview: (count: number) =>
      count > 1
        ? `${count} novas mensagens em uma conversa`
        : 'Nova mensagem em uma conversa',
    intro: (threadTitle?: string | null) =>
      threadTitle
        ? `Você recebeu novas mensagens na conversa “${threadTitle}” no OpenAthlete.`
        : 'Você recebeu novas mensagens em uma das suas conversas no OpenAthlete.',
    several: (count: number, threads: number) =>
      `Você recebeu ${count} novas mensagens em ${threads} conversas no OpenAthlete.`,
    openInbox: 'Abrir caixa de entrada',
    footerNote:
      'Estas mensagens foram agrupadas para evitar o envio de um e-mail para cada mensagem.',
    from: (senderName: string, time: string) => `De ${senderName} — ${time}`,
  },
  DE: {
    subject: 'Neue Nachrichten in deinem OpenAthlete-Postfach',
    title: 'Neue Nachrichten in deinem Postfach',
    preview: (count: number) =>
      count > 1
        ? `${count} neue Nachrichten in einer Unterhaltung`
        : 'Neue Nachricht in einer Unterhaltung',
    intro: (threadTitle?: string | null) =>
      threadTitle
        ? `Du hast neue Nachrichten in der Unterhaltung „${threadTitle}“ auf OpenAthlete erhalten.`
        : 'Du hast neue Nachrichten in einer deiner Unterhaltungen auf OpenAthlete erhalten.',
    several: (count: number, threads: number) =>
      `Du hast ${count} neue Nachrichten in ${threads} Unterhaltungen auf OpenAthlete erhalten.`,
    openInbox: 'Postfach öffnen',
    footerNote:
      'Diese Nachrichten wurden gebündelt, damit du nicht für jede einzelne Nachricht eine E-Mail bekommst.',
    from: (senderName: string, time: string) => `Von ${senderName} — ${time}`,
  },
  PL: {
    subject: 'Nowe wiadomości w Twojej skrzynce OpenAthlete',
    title: 'Nowe wiadomości w Twojej skrzynce',
    preview: (count: number) => {
      if (count <= 1) return 'Nowa wiadomość w rozmowie';
      const few =
        count % 10 >= 2 &&
        count % 10 <= 4 &&
        (count % 100 < 12 || count % 100 > 14);
      return few
        ? `${count} nowe wiadomości w rozmowie`
        : `${count} nowych wiadomości w rozmowie`;
    },
    intro: (threadTitle?: string | null) =>
      threadTitle
        ? `Masz nowe wiadomości w rozmowie „${threadTitle}” w OpenAthlete.`
        : 'Masz nowe wiadomości w jednej ze swoich rozmów w OpenAthlete.',
    several: (count: number, threads: number) =>
      `Nowe wiadomości w OpenAthlete: ${count}, w rozmowach: ${threads}.`,
    openInbox: 'Otwórz skrzynkę',
    footerNote:
      'Te wiadomości zostały zebrane razem, aby nie przychodził osobny e-mail o każdej z nich.',
    from: (senderName: string, time: string) => `Od ${senderName} — ${time}`,
  },
  NL: {
    subject: 'Nieuwe berichten in je OpenAthlete-inbox',
    title: 'Nieuwe berichten in je inbox',
    preview: (count: number) =>
      count > 1
        ? `${count} nieuwe berichten in een gesprek`
        : 'Nieuw bericht in een gesprek',
    intro: (threadTitle?: string | null) =>
      threadTitle
        ? `Je hebt nieuwe berichten ontvangen in het gesprek ‘${threadTitle}’ op OpenAthlete.`
        : 'Je hebt nieuwe berichten ontvangen in een van je gesprekken op OpenAthlete.',
    several: (count: number, threads: number) =>
      `Je hebt ${count} nieuwe berichten ontvangen in ${threads} gesprekken op OpenAthlete.`,
    openInbox: 'Inbox openen',
    footerNote:
      'Deze berichten zijn gebundeld, zodat je niet voor elk bericht apart een e-mail krijgt.',
    from: (senderName: string, time: string) => `Van ${senderName} — ${time}`,
  },
} as const;

const dateLocales: Record<EmailLanguage, string> = {
  ES: 'es-ES',
  FR: 'fr-FR',
  EN: 'en-US',
  IT: 'it-IT',
  PT_BR: 'pt-BR',
  DE: 'de-DE',
  PL: 'pl-PL',
  NL: 'nl-NL',
};

export function messageThreadNotificationSubject(
  language: EmailLanguage = Language.FR,
) {
  return translations[language].subject;
}

export function buildMessageThreadNotificationEmail({
  threadTitle,
  threadCount = 1,
  messages,
  messageCount = messages.length,
  inboxUrl,
  language = Language.FR,
}: {
  /** Of the only conversation: several are counted instead */
  threadTitle?: string | null;
  threadCount?: number;
  /** The latest ones, when there are too many to quote */
  messages: {
    senderName: string;
    contentSnippet: string;
    createdAtIso: string;
  }[];
  messageCount?: number;
  inboxUrl?: string;
  language?: EmailLanguage;
}) {
  const t = translations[language];
  const several = threadCount > 1 ? t.several(messageCount, threadCount) : null;

  const title = t.title;
  const preview = several ?? t.preview(messageCount);

  // Message contents are typed by users: the blocks escape them
  const items = messages.map((message) => ({
    body: message.contentSnippet,
    caption: t.from(
      message.senderName,
      new Date(message.createdAtIso).toLocaleString(dateLocales[language], {
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit',
      }),
    ),
  }));

  return renderEmail({
    language,
    title,
    preview,
    blocks: [
      heading(title),
      paragraph(several ?? t.intro(threadTitle)),
      ...(items.length > 0 ? [quotes(items)] : []),
      ...(inboxUrl ? [button({ href: inboxUrl, label: t.openInbox })] : []),
      note(t.footerNote),
    ],
  });
}
