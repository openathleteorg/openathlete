import type { EmailLanguage } from '@openathlete/shared';

import { button, paragraph, signature } from '../../core/blocks';
import { formatDay } from '../../core/format';
import { renderEmail } from '../../core/layout';
import { LifecycleEmail, LifecycleEmailProps, greeting } from './common';

/**
 * The two emails of a one-time Supporter payment, which nothing renews: a
 * word two weeks before it ends, and one when it has. Both neutral: the
 * person stopped nothing, their year of support simply ran its course.
 */
const translations = {
  FR: {
    ending: {
      subject: (date: string) => `votre soutien se termine le ${date}`,
      preview: 'Rien ne sera prélevé, et rien ne se renouvelle tout seul.',
      body: (date: string) =>
        `Vous avez soutenu OpenAthlete par un paiement unique. Vos avantages Supporter s'arrêtent le ${date} : rien ne sera prélevé, et rien ne se renouvelle tout seul.`,
      next: "Si vous voulez continuer, vous pouvez prolonger d'un an, en un seul paiement. Sinon, vous n'avez rien à faire : votre compte repassera en gratuit, avec toutes vos données et tout ce qu'il faut pour s'entraîner.",
      cta: "Prolonger d'un an",
      thanks: 'Merci pour cette année de soutien.',
    },
    ended: {
      subject: 'votre année de soutien est terminée',
      preview: 'Votre compte est repassé en gratuit, avec toutes vos données.',
      body: (date: string) =>
        `Votre soutien à OpenAthlete s'est terminé le ${date}. Votre compte est repassé en gratuit : vos données sont là, et tout ce qu'il faut pour s'entraîner reste disponible.`,
      next: "Merci d'avoir financé le projet pendant un an. Si vous souhaitez continuer, c'est par ici.",
      cta: 'Soutenir de nouveau',
      thanks: 'Merci encore.',
    },
  },
  EN: {
    ending: {
      subject: (date: string) => `your support ends on ${date}`,
      preview: 'Nothing will be charged, and nothing renews by itself.',
      body: (date: string) =>
        `You supported OpenAthlete with a one-time payment. Your Supporter perks stop on ${date}: nothing will be charged, and nothing renews by itself.`,
      next: 'If you want to go on, you can extend by a year, in a single payment. Otherwise there is nothing to do: your account goes back to the free plan, with all your data and everything you need to train.',
      cta: 'Extend by a year',
      thanks: 'Thank you for this year of support.',
    },
    ended: {
      subject: 'your year of support has ended',
      preview: 'Your account is back on the free plan, with all your data.',
      body: (date: string) =>
        `Your support for OpenAthlete ended on ${date}. Your account is back on the free plan: your data is there, and everything you need to train is still available.`,
      next: 'Thank you for funding the project for a year. If you would like to go on, it is this way.',
      cta: 'Support again',
      thanks: 'Thank you again.',
    },
  },
  IT: {
    ending: {
      subject: (date: string) => `il tuo sostegno termina il ${date}`,
      preview: 'Nessun addebito, e nulla si rinnova da solo.',
      body: (date: string) =>
        `Hai sostenuto OpenAthlete con un pagamento unico. I tuoi vantaggi Supporter terminano il ${date}: non verrà addebitato nulla, e nulla si rinnova da solo.`,
      next: 'Se vuoi continuare, puoi prolungare di un anno con un solo pagamento. Altrimenti non devi fare nulla: il tuo account tornerà gratuito, con tutti i tuoi dati e tutto ciò che serve per allenarti.',
      cta: 'Prolunga di un anno',
      thanks: 'Grazie per questo anno di sostegno.',
    },
    ended: {
      subject: 'il tuo anno di sostegno è terminato',
      preview: 'Il tuo account è tornato gratuito, con tutti i tuoi dati.',
      body: (date: string) =>
        `Il tuo sostegno a OpenAthlete è terminato il ${date}. Il tuo account è tornato gratuito: i tuoi dati ci sono, e tutto ciò che serve per allenarti resta disponibile.`,
      next: 'Grazie per aver finanziato il progetto per un anno. Se vuoi continuare, è da questa parte.',
      cta: 'Sostieni di nuovo',
      thanks: 'Grazie ancora.',
    },
  },
  ES: {
    ending: {
      subject: (date: string) => `tu apoyo termina el ${date}`,
      preview: 'No se cobrará nada, y nada se renueva solo.',
      body: (date: string) =>
        `Apoyaste a OpenAthlete con un pago único. Tus ventajas de Supporter terminan el ${date}: no se cobrará nada, y nada se renueva solo.`,
      next: 'Si quieres seguir, puedes prolongar un año con un solo pago. Si no, no tienes que hacer nada: tu cuenta volverá a ser gratuita, con todos tus datos y todo lo que necesitas para entrenar.',
      cta: 'Prolongar un año',
      thanks: 'Gracias por este año de apoyo.',
    },
    ended: {
      subject: 'tu año de apoyo ha terminado',
      preview: 'Tu cuenta vuelve a ser gratuita, con todos tus datos.',
      body: (date: string) =>
        `Tu apoyo a OpenAthlete terminó el ${date}. Tu cuenta vuelve a ser gratuita: tus datos siguen ahí, y todo lo que necesitas para entrenar sigue disponible.`,
      next: 'Gracias por financiar el proyecto durante un año. Si quieres seguir, es por aquí.',
      cta: 'Apoyar de nuevo',
      thanks: 'Gracias de nuevo.',
    },
  },
  PT_BR: {
    ending: {
      subject: (date: string) => `seu apoio termina em ${date}`,
      preview: 'Nada será cobrado, e nada se renova sozinho.',
      body: (date: string) =>
        `Você apoiou o OpenAthlete com um pagamento único. Suas vantagens de Supporter terminam em ${date}: nada será cobrado, e nada se renova sozinho.`,
      next: 'Se quiser continuar, você pode prolongar por um ano, em um único pagamento. Se não, não precisa fazer nada: sua conta volta a ser gratuita, com todos os seus dados e tudo o que você precisa para treinar.',
      cta: 'Prolongar por um ano',
      thanks: 'Obrigado por este ano de apoio.',
    },
    ended: {
      subject: 'seu ano de apoio terminou',
      preview: 'Sua conta voltou a ser gratuita, com todos os seus dados.',
      body: (date: string) =>
        `Seu apoio ao OpenAthlete terminou em ${date}. Sua conta voltou a ser gratuita: seus dados continuam aí, e tudo o que você precisa para treinar segue disponível.`,
      next: 'Obrigado por financiar o projeto durante um ano. Se quiser continuar, é por aqui.',
      cta: 'Apoiar de novo',
      thanks: 'Obrigado mais uma vez.',
    },
  },
  DE: {
    ending: {
      subject: (date: string) => `deine Unterstützung endet am ${date}`,
      preview:
        'Es wird nichts abgebucht, und nichts verlängert sich von selbst.',
      body: (date: string) =>
        `Du hast OpenAthlete mit einer einmaligen Zahlung unterstützt. Deine Supporter-Vorteile enden am ${date}: Es wird nichts abgebucht, und nichts verlängert sich von selbst.`,
      next: 'Wenn du weitermachen möchtest, kannst du mit einer einzigen Zahlung um ein Jahr verlängern. Sonst musst du nichts tun: Dein Konto wird wieder kostenlos, mit all deinen Daten und allem, was du zum Trainieren brauchst.',
      cta: 'Um ein Jahr verlängern',
      thanks: 'Danke für dieses Jahr Unterstützung.',
    },
    ended: {
      subject: 'dein Jahr Unterstützung ist zu Ende',
      preview: 'Dein Konto ist wieder kostenlos, mit all deinen Daten.',
      body: (date: string) =>
        `Deine Unterstützung für OpenAthlete ist am ${date} zu Ende gegangen. Dein Konto ist wieder kostenlos: Deine Daten sind da, und alles, was du zum Trainieren brauchst, bleibt verfügbar.`,
      next: 'Danke, dass du das Projekt ein Jahr lang finanziert hast. Wenn du weitermachen möchtest, geht es hier entlang.',
      cta: 'Wieder unterstützen',
      thanks: 'Nochmals danke.',
    },
  },
  PL: {
    ending: {
      subject: (date: string) => `Twoje wsparcie kończy się ${date}`,
      preview: 'Nic nie zostanie pobrane i nic nie odnawia się samo.',
      body: (date: string) =>
        `Wsparłeś OpenAthlete jednorazową płatnością. Twoje korzyści Supportera kończą się ${date}: nic nie zostanie pobrane i nic nie odnawia się samo.`,
      next: 'Jeśli chcesz kontynuować, możesz przedłużyć o rok jedną płatnością. Jeśli nie, nie musisz nic robić: Twoje konto wróci do planu darmowego, ze wszystkimi danymi i wszystkim, czego potrzebujesz do treningu.',
      cta: 'Przedłuż o rok',
      thanks: 'Dziękuję za ten rok wsparcia.',
    },
    ended: {
      subject: 'Twój rok wsparcia dobiegł końca',
      preview: 'Twoje konto wróciło do planu darmowego, ze wszystkimi danymi.',
      body: (date: string) =>
        `Twoje wsparcie dla OpenAthlete zakończyło się ${date}. Twoje konto wróciło do planu darmowego: Twoje dane są na miejscu, a wszystko, czego potrzebujesz do treningu, pozostaje dostępne.`,
      next: 'Dziękuję za finansowanie projektu przez rok. Jeśli chcesz kontynuować, zapraszam tutaj.',
      cta: 'Wesprzyj ponownie',
      thanks: 'Jeszcze raz dziękuję.',
    },
  },
  NL: {
    ending: {
      subject: (date: string) => `je steun eindigt op ${date}`,
      preview: 'Er wordt niets afgeschreven, en niets wordt vanzelf verlengd.',
      body: (date: string) =>
        `Je hebt OpenAthlete gesteund met een eenmalige betaling. Je Supporter-voordelen stoppen op ${date}: er wordt niets afgeschreven, en niets wordt vanzelf verlengd.`,
      next: 'Als je wilt doorgaan, kun je met één betaling met een jaar verlengen. Anders hoef je niets te doen: je account wordt weer gratis, met al je gegevens en alles wat je nodig hebt om te trainen.',
      cta: 'Met een jaar verlengen',
      thanks: 'Bedankt voor dit jaar steun.',
    },
    ended: {
      subject: 'je jaar steun is afgelopen',
      preview: 'Je account is weer gratis, met al je gegevens.',
      body: (date: string) =>
        `Je steun aan OpenAthlete is op ${date} afgelopen. Je account is weer gratis: je gegevens staan er nog, en alles wat je nodig hebt om te trainen blijft beschikbaar.`,
      next: 'Bedankt dat je het project een jaar lang hebt gefinancierd. Als je wilt doorgaan, kan dat hier.',
      cta: 'Opnieuw steunen',
      thanks: 'Nogmaals bedankt.',
    },
  },
} satisfies Record<EmailLanguage, unknown>;

interface Props extends LifecycleEmailProps {
  /** The day the support ends, or ended */
  endsOn: Date;
  subscriptionUrl: string;
}

function build(props: Props, which: 'ending' | 'ended'): LifecycleEmail {
  const t = translations[props.language][which];
  const date = formatDay(props.language, props.endsOn);
  const subject = typeof t.subject === 'function' ? t.subject(date) : t.subject;
  return {
    subject,
    ...renderEmail({
      language: props.language,
      title: subject,
      preview: t.preview,
      footer: props.footer,
      variant: 'letter',
      blocks: [
        paragraph(greeting(props.language, props.name)),
        paragraph(t.body(date)),
        paragraph(t.next),
        button({ href: props.subscriptionUrl, label: t.cta }),
        paragraph(t.thanks),
        signature(props.signature),
      ],
    }),
  };
}

/** Two weeks before a one-time support ends */
export function buildSupporterOnceEndingEmail(props: Props): LifecycleEmail {
  return build(props, 'ending');
}

/** Once it has ended: the account is on the free plan again */
export function buildSupporterOnceEndedEmail(props: Props): LifecycleEmail {
  return build(props, 'ended');
}
