import type { EmailLanguage } from '@openathlete/shared';

import { button, facts, paragraph, signature } from '../../core/blocks';
import { formatFullDay } from '../../core/format';
import { renderEmail } from '../../core/layout';
import { LifecycleEmail, LifecycleEmailProps, greeting } from './common';

interface Props extends LifecycleEmailProps {
  /** The plan as the app names it: Supporter, Coach, Coach Pro */
  plan: string;
  /** The day the subscription renews, and the last to stop it before */
  renewsOn: Date;
  /** What the renewal costs, formatted for the language */
  price: string;
  /** The subscription page, with the cancellation open */
  cancelUrl: string;
}

interface Texts {
  subject: (date: string) => string;
  preview: string;
  body: (plan: string, date: string, price: string) => string;
  keep: string;
  stop: (date: string) => string;
  renewal: string;
  amount: string;
  perYear: (price: string) => string;
  deadline: string;
  before: (date: string) => string;
  cta: string;
  thanks: string;
}

/**
 * The notice a yearly subscriber is owed before the renewal: when it
 * renews, for how much, and that they may stop it before, with the last
 * day to do so in a box of its own. Sent once a year, 45 days ahead.
 */
const translations: Record<EmailLanguage, Texts> = {
  FR: {
    subject: (date) => `votre abonnement se renouvelle le ${date}`,
    preview: 'La date, le montant, et comment ne pas le reconduire.',
    body: (plan, date, price) =>
      `Votre abonnement ${plan} à OpenAthlete se renouvelle le ${date}, pour un an, au prix de ${price}.`,
    keep: "Vous n'avez rien à faire pour continuer.",
    stop: (date) =>
      `Vous pouvez aussi ne pas le reconduire : résiliez à tout moment avant le ${date}, sans frais, depuis Réglages > Abonnement. Il s'arrêtera alors à la fin de la période déjà payée, et votre compte repassera en gratuit avec toutes vos données.`,
    renewal: 'Renouvellement',
    amount: 'Montant',
    perYear: (price) => `${price} pour un an`,
    deadline: 'Pour ne pas reconduire',
    before: (date) => `résilier avant le ${date}`,
    cta: 'Gérer ou résilier mon abonnement',
    thanks: 'Merci de soutenir OpenAthlete.',
  },
  EN: {
    subject: (date) => `your subscription renews on ${date}`,
    preview: 'The date, the amount, and how not to renew it.',
    body: (plan, date, price) =>
      `Your ${plan} subscription to OpenAthlete renews on ${date}, for one year, at ${price}.`,
    keep: 'There is nothing to do if you want to go on.',
    stop: (date) =>
      `You can also choose not to renew it: cancel at any time before ${date}, at no cost, from Settings > Subscription. It will then stop at the end of the period already paid for, and your account will go back to the free plan with all your data.`,
    renewal: 'Renewal',
    amount: 'Amount',
    perYear: (price) => `${price} for one year`,
    deadline: 'To not renew',
    before: (date) => `cancel before ${date}`,
    cta: 'Manage or cancel my subscription',
    thanks: 'Thank you for supporting OpenAthlete.',
  },
  IT: {
    subject: (date) => `il tuo abbonamento si rinnova il ${date}`,
    preview: 'La data, l’importo e come non rinnovarlo.',
    body: (plan, date, price) =>
      `Il tuo abbonamento ${plan} a OpenAthlete si rinnova il ${date}, per un anno, al prezzo di ${price}.`,
    keep: 'Per continuare non devi fare nulla.',
    stop: (date) =>
      `Puoi anche non rinnovarlo: disdici in qualsiasi momento prima del ${date}, senza costi, da Impostazioni > Abbonamento. Terminerà allora alla fine del periodo già pagato, e il tuo account tornerà gratuito con tutti i tuoi dati.`,
    renewal: 'Rinnovo',
    amount: 'Importo',
    perYear: (price) => `${price} per un anno`,
    deadline: 'Per non rinnovare',
    before: (date) => `disdire prima del ${date}`,
    cta: 'Gestisci o disdici il mio abbonamento',
    thanks: 'Grazie di sostenere OpenAthlete.',
  },
  ES: {
    subject: (date) => `tu suscripción se renueva el ${date}`,
    preview: 'La fecha, el importe y cómo no renovarla.',
    body: (plan, date, price) =>
      `Tu suscripción ${plan} a OpenAthlete se renueva el ${date}, por un año, por ${price}.`,
    keep: 'Para continuar no tienes que hacer nada.',
    stop: (date) =>
      `También puedes no renovarla: cancela en cualquier momento antes del ${date}, sin coste, desde Ajustes > Suscripción. Terminará entonces al final del periodo ya pagado, y tu cuenta volverá a ser gratuita con todos tus datos.`,
    renewal: 'Renovación',
    amount: 'Importe',
    perYear: (price) => `${price} por un año`,
    deadline: 'Para no renovar',
    before: (date) => `cancelar antes del ${date}`,
    cta: 'Gestionar o cancelar mi suscripción',
    thanks: 'Gracias por apoyar a OpenAthlete.',
  },
  PT_BR: {
    subject: (date) => `sua assinatura será renovada em ${date}`,
    preview: 'A data, o valor e como não renovar.',
    body: (plan, date, price) =>
      `Sua assinatura ${plan} do OpenAthlete será renovada em ${date}, por um ano, por ${price}.`,
    keep: 'Para continuar, você não precisa fazer nada.',
    stop: (date) =>
      `Você também pode não renovar: cancele a qualquer momento antes de ${date}, sem custo, em Configurações > Assinatura. Ela terminará então no fim do período já pago, e sua conta voltará ao plano gratuito com todos os seus dados.`,
    renewal: 'Renovação',
    amount: 'Valor',
    perYear: (price) => `${price} por um ano`,
    deadline: 'Para não renovar',
    before: (date) => `cancelar antes de ${date}`,
    cta: 'Gerenciar ou cancelar minha assinatura',
    thanks: 'Obrigado por apoiar o OpenAthlete.',
  },
  DE: {
    subject: (date) => `dein Abo verlängert sich am ${date}`,
    preview: 'Das Datum, der Betrag und wie du es nicht verlängerst.',
    body: (plan, date, price) =>
      `Dein ${plan}-Abo bei OpenAthlete verlängert sich am ${date} um ein Jahr, zum Preis von ${price}.`,
    keep: 'Wenn du weitermachen möchtest, musst du nichts tun.',
    stop: (date) =>
      `Du kannst es auch nicht verlängern: Kündige jederzeit vor dem ${date}, kostenlos, unter Einstellungen > Abo. Es endet dann mit dem bereits bezahlten Zeitraum, und dein Konto wird wieder kostenlos, mit all deinen Daten.`,
    renewal: 'Verlängerung',
    amount: 'Betrag',
    perYear: (price) => `${price} für ein Jahr`,
    deadline: 'Um nicht zu verlängern',
    before: (date) => `vor dem ${date} kündigen`,
    cta: 'Mein Abo verwalten oder kündigen',
    thanks: 'Danke, dass du OpenAthlete unterstützt.',
  },
  PL: {
    subject: (date) => `Twoja subskrypcja odnowi się ${date}`,
    preview: 'Data, kwota i jak jej nie odnawiać.',
    body: (plan, date, price) =>
      `Twoja subskrypcja ${plan} w OpenAthlete odnowi się ${date}, na rok, w cenie ${price}.`,
    keep: 'Aby kontynuować, nie musisz nic robić.',
    stop: (date) =>
      `Możesz też jej nie odnawiać: anuluj w dowolnym momencie przed ${date}, bez kosztów, w Ustawienia > Subskrypcja. Zakończy się wtedy wraz z opłaconym już okresem, a Twoje konto wróci do planu bezpłatnego ze wszystkimi danymi.`,
    renewal: 'Odnowienie',
    amount: 'Kwota',
    perYear: (price) => `${price} za rok`,
    deadline: 'Aby nie odnawiać',
    before: (date) => `anuluj przed ${date}`,
    cta: 'Zarządzaj subskrypcją lub ją anuluj',
    thanks: 'Dziękuję za wspieranie OpenAthlete.',
  },
  NL: {
    subject: (date) => `je abonnement wordt verlengd op ${date}`,
    preview: 'De datum, het bedrag en hoe je het niet verlengt.',
    body: (plan, date, price) =>
      `Je ${plan}-abonnement bij OpenAthlete wordt op ${date} met een jaar verlengd, voor ${price}.`,
    keep: 'Wil je doorgaan, dan hoef je niets te doen.',
    stop: (date) =>
      `Je kunt het ook niet verlengen: zeg op elk moment vóór ${date} op, zonder kosten, via Instellingen > Abonnement. Het stopt dan aan het einde van de al betaalde periode, en je account wordt weer gratis, met al je gegevens.`,
    renewal: 'Verlenging',
    amount: 'Bedrag',
    perYear: (price) => `${price} voor een jaar`,
    deadline: 'Om niet te verlengen',
    before: (date) => `opzeggen vóór ${date}`,
    cta: 'Mijn abonnement beheren of opzeggen',
    thanks: 'Bedankt dat je OpenAthlete steunt.',
  },
};

export function buildRenewalNoticeEmail(props: Props): LifecycleEmail {
  const t = translations[props.language];
  const date = formatFullDay(props.language, props.renewsOn);
  const subject = t.subject(date);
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
        paragraph(t.body(props.plan, date, props.price)),
        // The last day to stop the renewal, where it cannot be missed
        facts([
          { label: t.renewal, value: date },
          { label: t.amount, value: t.perYear(props.price) },
          { label: t.deadline, value: t.before(date) },
        ]),
        paragraph(t.keep),
        paragraph(t.stop(date)),
        button({ href: props.cancelUrl, label: t.cta }),
        paragraph(t.thanks),
        signature(props.signature),
      ],
    }),
  };
}
