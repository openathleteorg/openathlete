import type { EmailLanguage } from '@openathlete/shared';

import { paragraph, signature } from '../../core/blocks';
import { formatFullDay } from '../../core/format';
import { renderEmail } from '../../core/layout';
import { LifecycleEmail, LifecycleEmailProps, greeting } from './common';

interface Props extends LifecycleEmailProps {
  /** The plan paid on the web, as the app names it: Coach, Coach Pro */
  plan: string;
  store: 'apple' | 'google';
  /** The day the Coach plan ends, when it is set to */
  planEndsOn: Date | null;
  /** The day the store charges Supporter again */
  renewsOn: Date;
}

const STORE_NAMES = { apple: 'App Store', google: 'Google Play' };

const translations: Record<
  EmailLanguage,
  {
    subject: string;
    preview: string;
    body: (plan: string, store: string, date: string) => string;
    included: (plan: string) => string;
    stop: Record<Props['store'], string>;
    /** The Coach plan is itself set to end */
    ending: (date: string) => string;
    help: string;
  }
> = {
  FR: {
    subject: 'vous risquez de payer deux abonnements',
    preview: 'Votre abonnement mobile est encore prévu pour se renouveler.',
    body: (plan, store, date) =>
      `Vous avez le plan ${plan} sur notre site, et votre abonnement Supporter pris sur ${store} est encore prévu pour se renouveler le ${date}.`,
    included: (plan) =>
      `Le plan ${plan} comprend déjà tous les avantages Supporter : vous pouvez arrêter ce renouvellement sans rien perdre. Nous ne pouvons pas le faire à votre place.`,
    stop: {
      apple:
        'Sur votre iPhone : Réglages > votre nom > Abonnements > OpenAthlete > Annuler l’abonnement.',
      google:
        'Sur votre téléphone Android : Google Play > votre profil > Paiements et abonnements > Abonnements > OpenAthlete > Résilier.',
    },
    ending: (date) =>
      `Votre plan Coach est prévu pour s’arrêter le ${date}. Si vous revenez volontairement à Supporter ensuite, vous n’avez rien à faire.`,
    help: 'Une question ? Répondez à cet email.',
  },
  EN: {
    subject: 'you may pay for two subscriptions',
    preview: 'Your mobile subscription is still set to renew.',
    body: (plan, store, date) =>
      `You have the ${plan} plan on our website, and your Supporter subscription from ${store} is still set to renew on ${date}.`,
    included: (plan) =>
      `The ${plan} plan already includes all the Supporter perks: you can stop this renewal without losing anything. We cannot do it for you.`,
    stop: {
      apple:
        'On your iPhone: Settings > your name > Subscriptions > OpenAthlete > Cancel Subscription.',
      google:
        'On your Android phone: Google Play > your profile > Payments & subscriptions > Subscriptions > OpenAthlete > Cancel subscription.',
    },
    ending: (date) =>
      `Your Coach plan is set to end on ${date}. If you mean to go back to Supporter after it, there is nothing to do.`,
    help: 'Any question? Reply to this email.',
  },
  IT: {
    subject: 'rischi di pagare due abbonamenti',
    preview: 'Il tuo abbonamento mobile è ancora impostato per rinnovarsi.',
    body: (plan, store, date) =>
      `Hai il piano ${plan} sul nostro sito e il tuo abbonamento Supporter preso su ${store} è ancora impostato per rinnovarsi il ${date}.`,
    included: (plan) =>
      `Il piano ${plan} comprende già tutti i vantaggi Supporter: puoi fermare questo rinnovo senza perdere nulla. Non possiamo farlo noi al posto tuo.`,
    stop: {
      apple:
        'Sul tuo iPhone: Impostazioni > il tuo nome > Abbonamenti > OpenAthlete > Annulla abbonamento.',
      google:
        'Sul tuo telefono Android: Google Play > il tuo profilo > Pagamenti e abbonamenti > Abbonamenti > OpenAthlete > Annulla abbonamento.',
    },
    ending: (date) =>
      `Il tuo piano Coach terminerà il ${date}. Se vuoi tornare a Supporter dopo quella data, non devi fare nulla.`,
    help: 'Una domanda? Rispondi a questa email.',
  },
  ES: {
    subject: 'puede que pagues dos suscripciones',
    preview: 'Tu suscripción móvil sigue programada para renovarse.',
    body: (plan, store, date) =>
      `Tienes el plan ${plan} en nuestra web y tu suscripción Supporter de ${store} sigue programada para renovarse el ${date}.`,
    included: (plan) =>
      `El plan ${plan} ya incluye todas las ventajas Supporter: puedes detener esta renovación sin perder nada. Nosotros no podemos hacerlo por ti.`,
    stop: {
      apple:
        'En tu iPhone: Ajustes > tu nombre > Suscripciones > OpenAthlete > Cancelar suscripción.',
      google:
        'En tu teléfono Android: Google Play > tu perfil > Pagos y suscripciones > Suscripciones > OpenAthlete > Cancelar suscripción.',
    },
    ending: (date) =>
      `Tu plan Coach terminará el ${date}. Si quieres volver a Supporter después, no tienes que hacer nada.`,
    help: '¿Alguna pregunta? Responde a este correo.',
  },
  PT_BR: {
    subject: 'você pode pagar duas assinaturas',
    preview: 'Sua assinatura móvel ainda está programada para renovar.',
    body: (plan, store, date) =>
      `Você tem o plano ${plan} no nosso site, e sua assinatura Supporter feita na ${store} ainda está programada para renovar em ${date}.`,
    included: (plan) =>
      `O plano ${plan} já inclui todas as vantagens Supporter: você pode interromper essa renovação sem perder nada. Não podemos fazer isso por você.`,
    stop: {
      apple:
        'No seu iPhone: Ajustes > seu nome > Assinaturas > OpenAthlete > Cancelar Assinatura.',
      google:
        'No seu celular Android: Google Play > seu perfil > Pagamentos e assinaturas > Assinaturas > OpenAthlete > Cancelar assinatura.',
    },
    ending: (date) =>
      `Seu plano Coach está programado para terminar em ${date}. Se você quer voltar ao Supporter depois disso, não precisa fazer nada.`,
    help: 'Alguma dúvida? Responda a este e-mail.',
  },
  DE: {
    subject: 'du zahlst möglicherweise zwei Abos',
    preview: 'Dein mobiles Abo verlängert sich weiterhin.',
    body: (plan, store, date) =>
      `Du hast den Tarif ${plan} auf unserer Website, und dein Supporter-Abo über ${store} verlängert sich weiterhin am ${date}.`,
    included: (plan) =>
      `Der Tarif ${plan} enthält bereits alle Supporter-Vorteile: Du kannst diese Verlängerung stoppen, ohne etwas zu verlieren. Wir können das nicht für dich tun.`,
    stop: {
      apple:
        'Auf deinem iPhone: Einstellungen > dein Name > Abonnements > OpenAthlete > Abonnement kündigen.',
      google:
        'Auf deinem Android-Telefon: Google Play > dein Profil > Zahlungen und Abos > Abos > OpenAthlete > Abo kündigen.',
    },
    ending: (date) =>
      `Dein Coach-Tarif endet am ${date}. Wenn du danach bewusst zu Supporter zurückkehren möchtest, musst du nichts tun.`,
    help: 'Fragen? Antworte einfach auf diese E-Mail.',
  },
  PL: {
    subject: 'możesz zapłacić za dwie subskrypcje',
    preview: 'Twoja subskrypcja mobilna nadal ma się odnowić.',
    body: (plan, store, date) =>
      `Masz plan ${plan} na naszej stronie, a Twoja subskrypcja Supporter w ${store} nadal ma się odnowić ${date}.`,
    included: (plan) =>
      `Plan ${plan} obejmuje już wszystkie korzyści Supporter: możesz zatrzymać to odnowienie, niczego nie tracąc. Nie możemy zrobić tego za Ciebie.`,
    stop: {
      apple:
        'Na iPhonie: Ustawienia > Twoje imię i nazwisko > Subskrypcje > OpenAthlete > Anuluj subskrypcję.',
      google:
        'Na telefonie z Androidem: Google Play > Twój profil > Płatności i subskrypcje > Subskrypcje > OpenAthlete > Anuluj subskrypcję.',
    },
    ending: (date) =>
      `Twój plan Coach zakończy się ${date}. Jeśli chcesz potem wrócić do Supporter, nie musisz nic robić.`,
    help: 'Masz pytanie? Odpowiedz na tę wiadomość.',
  },
  NL: {
    subject: 'je betaalt mogelijk twee abonnementen',
    preview: 'Je mobiele abonnement wordt nog steeds verlengd.',
    body: (plan, store, date) =>
      `Je hebt het ${plan}-abonnement op onze website, en je Supporter-abonnement via ${store} wordt nog steeds verlengd op ${date}.`,
    included: (plan) =>
      `${plan} bevat al alle Supporter-voordelen: je kunt deze verlenging stoppen zonder iets te verliezen. Wij kunnen dat niet voor je doen.`,
    stop: {
      apple:
        'Op je iPhone: Instellingen > je naam > Abonnementen > OpenAthlete > Zeg abonnement op.',
      google:
        'Op je Android-telefoon: Google Play > je profiel > Betalingen en abonnementen > Abonnementen > OpenAthlete > Abonnement opzeggen.',
    },
    ending: (date) =>
      `Je Coach-abonnement stopt op ${date}. Wil je daarna terug naar Supporter, dan hoef je niets te doen.`,
    help: 'Een vraag? Beantwoord deze e-mail.',
  },
};

/** A store would charge Supporter on top of a Coach plan: how to stop it */
export function buildStoreStillRenewsEmail(props: Props): LifecycleEmail {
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
        paragraph(
          t.body(
            props.plan,
            STORE_NAMES[props.store],
            formatFullDay(props.language, props.renewsOn),
          ),
        ),
        paragraph(t.included(props.plan)),
        paragraph(t.stop[props.store]),
        ...(props.planEndsOn
          ? [
              paragraph(
                t.ending(formatFullDay(props.language, props.planEndsOn)),
              ),
            ]
          : []),
        paragraph(t.help),
        signature(props.signature),
      ],
    }),
  };
}
