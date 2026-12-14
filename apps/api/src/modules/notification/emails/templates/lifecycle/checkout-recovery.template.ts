import type { EmailLanguage } from '@openathlete/shared';

import { button, paragraph, signature } from '../../core/blocks';
import { renderEmail } from '../../core/layout';
import { LifecycleEmail, LifecycleEmailProps, greeting } from './common';

interface Props extends LifecycleEmailProps {
  /** Stripe's link that reopens the payment page left unpaid */
  recoveryUrl: string;
}

const translations: Record<
  EmailLanguage,
  {
    subject: string;
    preview: string;
    body: string;
    cta: string;
    ignore: string;
  }
> = {
  FR: {
    subject: 'votre page de paiement est encore ouverte',
    preview: 'Un lien pour reprendre où vous en étiez.',
    body: "Vous avez ouvert une page de paiement sur OpenAthlete sans aller au bout. Si ce n'était pas voulu, ce lien la rouvre telle que vous l'avez laissée.",
    cta: 'Reprendre mon paiement',
    ignore:
      "Si vous avez changé d'avis, ignorez ce message : rien n'a été débité. Et si quelque chose vous a bloqué, répondez-moi, je lis tout.",
  },
  EN: {
    subject: 'your payment page is still open',
    preview: 'One link to pick up where you left off.',
    body: 'You opened a payment page on OpenAthlete and did not finish. If that was not on purpose, this link reopens it as you left it.',
    cta: 'Finish my payment',
    ignore:
      'If you changed your mind, ignore this email: nothing was charged. And if something got in the way, reply to me, I read everything.',
  },
  IT: {
    subject: 'la tua pagina di pagamento è ancora aperta',
    preview: 'Un link per riprendere da dove eri rimasto.',
    body: 'Hai aperto una pagina di pagamento su OpenAthlete senza arrivare in fondo. Se non era voluto, questo link la riapre così come l’hai lasciata.',
    cta: 'Completa il pagamento',
    ignore:
      'Se hai cambiato idea, ignora questo messaggio: non è stato addebitato nulla. E se qualcosa ti ha bloccato, rispondimi, leggo tutto.',
  },
  ES: {
    subject: 'tu página de pago sigue abierta',
    preview: 'Un enlace para retomarlo donde lo dejaste.',
    body: 'Abriste una página de pago en OpenAthlete y no llegaste al final. Si no fue a propósito, este enlace la vuelve a abrir tal como la dejaste.',
    cta: 'Terminar mi pago',
    ignore:
      'Si has cambiado de idea, ignora este mensaje: no se ha cobrado nada. Y si algo te lo impidió, respóndeme, lo leo todo.',
  },
  PT_BR: {
    subject: 'sua página de pagamento ainda está aberta',
    preview: 'Um link para continuar de onde você parou.',
    body: 'Você abriu uma página de pagamento no OpenAthlete e não foi até o fim. Se não foi de propósito, este link a reabre como você deixou.',
    cta: 'Concluir meu pagamento',
    ignore:
      'Se você mudou de ideia, ignore esta mensagem: nada foi cobrado. E se algo atrapalhou, responda para mim, eu leio tudo.',
  },
  DE: {
    subject: 'deine Zahlungsseite ist noch offen',
    preview: 'Ein Link, um dort weiterzumachen, wo du aufgehört hast.',
    body: 'Du hast bei OpenAthlete eine Zahlungsseite geöffnet und nicht abgeschlossen. Falls das keine Absicht war, öffnet dieser Link sie wieder so, wie du sie verlassen hast.',
    cta: 'Zahlung abschließen',
    ignore:
      'Wenn du es dir anders überlegt hast, ignoriere diese E-Mail: Es wurde nichts abgebucht. Und falls etwas im Weg stand, antworte mir, ich lese alles.',
  },
  PL: {
    subject: 'Twoja strona płatności jest nadal otwarta',
    preview: 'Jeden link, by wrócić tam, gdzie skończyłeś.',
    body: 'Strona płatności otwarta w OpenAthlete nie została dokończona. Jeśli to nie było celowe, ten link otwiera ją ponownie w tym samym stanie.',
    cta: 'Dokończ płatność',
    ignore:
      'Jeśli to zmiana zdania, zignoruj tę wiadomość: nic nie zostało pobrane. A jeśli coś stanęło na przeszkodzie, odpisz mi, czytam wszystko.',
  },
  NL: {
    subject: 'je betaalpagina staat nog open',
    preview: 'Eén link om verder te gaan waar je was gebleven.',
    body: 'Je hebt bij OpenAthlete een betaalpagina geopend en niet afgerond. Als dat niet de bedoeling was, opent deze link haar weer zoals je haar achterliet.',
    cta: 'Mijn betaling afronden',
    ignore:
      'Ben je van gedachten veranderd, negeer dan deze e-mail: er is niets afgeschreven. En als iets in de weg zat, antwoord me dan, ik lees alles.',
  },
};

/** A payment page left unpaid: the link that reopens it, once */
export function buildCheckoutRecoveryEmail(props: Props): LifecycleEmail {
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
        button({ href: props.recoveryUrl, label: t.cta }),
        paragraph(t.ignore),
        signature(props.signature),
      ],
    }),
  };
}
