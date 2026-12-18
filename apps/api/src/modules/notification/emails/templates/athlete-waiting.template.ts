import { AthleteWaitingProps, EmailLanguage } from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';

import { button, heading, note, paragraph } from '../core/blocks';
import { formatEuros } from '../core/format';
import { renderEmail } from '../core/layout';

interface Plan {
  free: number;
  athletes: number;
  month: string;
  year: string;
}

interface Texts {
  title: (athlete: string) => string;
  /** On the free limit: why the athlete waits */
  free: (athlete: string, v: Plan) => string;
  /** What Coach costs, with the days nothing is charged */
  priceWithFreeDays: (v: Plan, days: number) => string;
  price: (v: Plan) => string;
  /** On a paid plan that is full */
  full: (athlete: string) => string;
  then: (athlete: string) => string;
  buttonLabel: string;
  buttonLabelFull: string;
  requestNote: string;
}

/**
 * To a coach whose athlete answered (invitation accepted, join link used)
 * while there was no room left. About their own invitation and account:
 * what it takes to let the athlete in, with the price said plainly.
 */
const translations: Record<EmailLanguage, Texts> = {
  FR: {
    title: (athlete) => `${athlete} attend de vous rejoindre`,
    free: (athlete, v) =>
      `${athlete} a répondu à votre invitation. Vous suivez déjà ${v.free} athlètes, la limite du compte gratuit : pour l'accueillir, il faut le plan Coach.`,
    priceWithFreeDays: (v, days) =>
      `Le plan Coach, c'est jusqu'à ${v.athletes} athlètes et les outils coach, pour ${v.month} par mois ou ${v.year} par an. Une carte est demandée, mais rien n'est prélevé pendant les ${days} premiers jours : si vous résiliez avant, en un clic, vous ne payez rien.`,
    price: (v) =>
      `Le plan Coach, c'est jusqu'à ${v.athletes} athlètes et les outils coach, pour ${v.month} par mois ou ${v.year} par an, résiliable à tout moment.`,
    full: (athlete) =>
      `${athlete} a répondu à votre invitation, mais votre plan est complet : son arrivée attend que vous passiez au plan supérieur.`,
    then: (athlete) =>
      `Dès que c'est fait, ${athlete} rejoint vos athlètes, sans rien avoir à refaire.`,
    buttonLabel: 'Voir le plan Coach',
    buttonLabelFull: 'Voir les plans',
    requestNote:
      'Si vous ne faites rien, rien ne change : vos athlètes restent, et sa demande attend dans vos invitations (Paramètres), où vous pouvez aussi la refuser. Vos athlètes ne paient rien.',
  },
  EN: {
    title: (athlete) => `${athlete} is waiting to join you`,
    free: (athlete, v) =>
      `${athlete} answered your invitation. You already follow ${v.free} athletes, the limit of the free account: to take them in, you need the Coach plan.`,
    priceWithFreeDays: (v, days) =>
      `The Coach plan is up to ${v.athletes} athletes and the coach tools, for ${v.month} a month or ${v.year} a year. A card is asked for, but nothing is charged during the first ${days} days: if you cancel before, in one click, you pay nothing.`,
    price: (v) =>
      `The Coach plan is up to ${v.athletes} athletes and the coach tools, for ${v.month} a month or ${v.year} a year. Cancel at any time.`,
    full: (athlete) =>
      `${athlete} answered your invitation, but your plan is full: they will join once you move to the plan above.`,
    then: (athlete) =>
      `As soon as that is done, ${athlete} joins your athletes, with nothing to do again.`,
    buttonLabel: 'See the Coach plan',
    buttonLabelFull: 'See the plans',
    requestNote:
      'If you do nothing, nothing changes: your athletes stay, and the request waits in your invitations (Settings), where you can also decline it. Your athletes pay nothing.',
  },
  IT: {
    title: (athlete) => `${athlete} aspetta di unirsi a te`,
    free: (athlete, v) =>
      `${athlete} ha risposto al tuo invito. Segui già ${v.free} atleti, il limite dell'account gratuito: il suo arrivo aspetta il tuo passaggio al piano Coach.`,
    priceWithFreeDays: (v, days) =>
      `Il piano Coach significa fino a ${v.athletes} atleti e gli strumenti del coach, a ${v.month} al mese o ${v.year} all'anno. Viene richiesta una carta, ma nei primi ${days} giorni non viene addebitato nulla: se disdici prima, con un clic, non paghi nulla.`,
    price: (v) =>
      `Il piano Coach significa fino a ${v.athletes} atleti e gli strumenti del coach, a ${v.month} al mese o ${v.year} all'anno. Puoi disdire quando vuoi.`,
    full: (athlete) =>
      `${athlete} ha risposto al tuo invito, ma il tuo piano è al completo: il suo arrivo aspetta il tuo passaggio al piano superiore.`,
    then: (athlete) =>
      `Appena fatto, ${athlete} si unisce ai tuoi atleti, senza dover rifare nulla.`,
    buttonLabel: 'Vedi il piano Coach',
    buttonLabelFull: 'Vedi i piani',
    requestNote:
      'Se non fai nulla, non cambia nulla: i tuoi atleti restano, e la richiesta aspetta tra i tuoi inviti (Impostazioni), dove puoi anche rifiutarla. I tuoi atleti non pagano nulla.',
  },
  ES: {
    title: (athlete) => `${athlete} espera para unirse a ti`,
    free: (athlete, v) =>
      `${athlete} ha respondido a tu invitación. Ya sigues a ${v.free} atletas, el límite de la cuenta gratuita: su llegada espera a que pases al plan Coach.`,
    priceWithFreeDays: (v, days) =>
      `El plan Coach son hasta ${v.athletes} atletas y las herramientas de entrenador, por ${v.month} al mes o ${v.year} al año. Se pide una tarjeta, pero no se cobra nada durante los primeros ${days} días: si cancelas antes, con un clic, no pagas nada.`,
    price: (v) =>
      `El plan Coach son hasta ${v.athletes} atletas y las herramientas de entrenador, por ${v.month} al mes o ${v.year} al año. Puedes cancelar cuando quieras.`,
    full: (athlete) =>
      `${athlete} ha respondido a tu invitación, pero tu plan está completo: su llegada espera a que pases al plan superior.`,
    then: (athlete) =>
      `En cuanto lo hagas, ${athlete} se une a tus atletas, sin tener que repetir nada.`,
    buttonLabel: 'Ver el plan Coach',
    buttonLabelFull: 'Ver los planes',
    requestNote:
      'Si no haces nada, nada cambia: tus atletas se quedan, y la solicitud espera en tus invitaciones (Ajustes), donde también puedes rechazarla. Tus atletas no pagan nada.',
  },
  PT_BR: {
    title: (athlete) => `${athlete} está esperando para se juntar a você`,
    free: (athlete, v) =>
      `${athlete} respondeu ao seu convite. Você já acompanha ${v.free} atletas, o limite da conta gratuita: a chegada depende de você passar para o plano Coach.`,
    priceWithFreeDays: (v, days) =>
      `O plano Coach são até ${v.athletes} atletas e as ferramentas de treinador, por ${v.month} por mês ou ${v.year} por ano. Um cartão é solicitado, mas nada é cobrado nos primeiros ${days} dias: se você cancelar antes, com um clique, não paga nada.`,
    price: (v) =>
      `O plano Coach são até ${v.athletes} atletas e as ferramentas de treinador, por ${v.month} por mês ou ${v.year} por ano. Cancele quando quiser.`,
    full: (athlete) =>
      `${athlete} respondeu ao seu convite, mas o seu plano está completo: a chegada depende de você passar para o plano acima.`,
    then: (athlete) =>
      `Assim que isso for feito, ${athlete} entra nos seus atletas, sem precisar refazer nada.`,
    buttonLabel: 'Ver o plano Coach',
    buttonLabelFull: 'Ver os planos',
    requestNote:
      'Se você não fizer nada, nada muda: seus atletas ficam, e o pedido aguarda nos seus convites (Configurações), onde você também pode recusá-lo. Seus atletas não pagam nada.',
  },
  DE: {
    title: (athlete) => `${athlete} wartet darauf, zu dir zu kommen`,
    free: (athlete, v) =>
      `${athlete} hat auf deine Einladung geantwortet. Du betreust bereits ${v.free} Athleten, die Grenze des kostenlosen Kontos: Der Beitritt wartet, bis du zum Coach-Tarif wechselst.`,
    priceWithFreeDays: (v, days) =>
      `Der Coach-Tarif heißt bis zu ${v.athletes} Athleten und die Coach-Werkzeuge, für ${v.month} im Monat oder ${v.year} im Jahr. Eine Karte wird verlangt, aber in den ersten ${days} Tagen wird nichts abgebucht: Kündigst du vorher, mit einem Klick, zahlst du nichts.`,
    price: (v) =>
      `Der Coach-Tarif heißt bis zu ${v.athletes} Athleten und die Coach-Werkzeuge, für ${v.month} im Monat oder ${v.year} im Jahr. Jederzeit kündbar.`,
    full: (athlete) =>
      `${athlete} hat auf deine Einladung geantwortet, aber dein Tarif ist voll: Der Beitritt wartet, bis du zum nächsten Tarif wechselst.`,
    then: (athlete) =>
      `Sobald das erledigt ist, gehört ${athlete} zu deinen Athleten, ohne etwas wiederholen zu müssen.`,
    buttonLabel: 'Coach-Tarif ansehen',
    buttonLabelFull: 'Tarife ansehen',
    requestNote:
      'Wenn du nichts tust, ändert sich nichts: Deine Athleten bleiben, und die Anfrage wartet in deinen Einladungen (Einstellungen), wo du sie auch ablehnen kannst. Deine Athleten zahlen nichts.',
  },
  PL: {
    title: (athlete) => `${athlete} czeka, aby do Ciebie dołączyć`,
    free: (athlete, v) =>
      `${athlete} odpowiada na Twoje zaproszenie. Prowadzisz już ${v.free} zawodników, czyli limit darmowego konta: dołączenie czeka, aż przejdziesz na plan Coach.`,
    priceWithFreeDays: (v, days) =>
      `Plan Coach to do ${v.athletes} zawodników i narzędzia trenera, za ${v.month} miesięcznie lub ${v.year} rocznie. Wymagana jest karta, ale przez pierwsze ${days} dni nic nie jest pobierane: jeśli zrezygnujesz wcześniej, jednym kliknięciem, nic nie płacisz.`,
    price: (v) =>
      `Plan Coach to do ${v.athletes} zawodników i narzędzia trenera, za ${v.month} miesięcznie lub ${v.year} rocznie. Możesz zrezygnować w każdej chwili.`,
    full: (athlete) =>
      `${athlete} odpowiada na Twoje zaproszenie, ale Twój plan jest pełny: dołączenie czeka, aż przejdziesz na wyższy plan.`,
    then: (athlete) =>
      `Gdy tylko to zrobisz, ${athlete} dołączy do Twoich zawodników, bez powtarzania czegokolwiek.`,
    buttonLabel: 'Zobacz plan Coach',
    buttonLabelFull: 'Zobacz plany',
    requestNote:
      'Jeśli nic nie zrobisz, nic się nie zmieni: Twoi zawodnicy zostają, a prośba czeka w Twoich zaproszeniach (Ustawienia), gdzie możesz ją też odrzucić. Twoi zawodnicy nic nie płacą.',
  },
  NL: {
    title: (athlete) => `${athlete} wacht om zich bij je aan te sluiten`,
    free: (athlete, v) =>
      `${athlete} heeft op je uitnodiging gereageerd. Je volgt al ${v.free} atleten, de limiet van het gratis account: de aansluiting wacht tot je overstapt naar het Coach-abonnement.`,
    priceWithFreeDays: (v, days) =>
      `Het Coach-abonnement is tot ${v.athletes} atleten en de coachtools, voor ${v.month} per maand of ${v.year} per jaar. Er wordt een kaart gevraagd, maar de eerste ${days} dagen wordt er niets afgeschreven: zeg je eerder op, met één klik, dan betaal je niets.`,
    price: (v) =>
      `Het Coach-abonnement is tot ${v.athletes} atleten en de coachtools, voor ${v.month} per maand of ${v.year} per jaar. Altijd opzegbaar.`,
    full: (athlete) =>
      `${athlete} heeft op je uitnodiging gereageerd, maar je abonnement is vol: de aansluiting wacht tot je overstapt naar het abonnement erboven.`,
    then: (athlete) =>
      `Zodra dat gedaan is, hoort ${athlete} bij je atleten, zonder iets opnieuw te hoeven doen.`,
    buttonLabel: 'Coach-abonnement bekijken',
    buttonLabelFull: 'Abonnementen bekijken',
    requestNote:
      'Doe je niets, dan verandert er niets: je atleten blijven, en het verzoek wacht bij je uitnodigingen (Instellingen), waar je het ook kunt weigeren. Je atleten betalen niets.',
  },
};

export function buildAthleteWaitingEmail({
  athleteName,
  url,
  coach,
  language = Language.FR,
}: AthleteWaitingProps & { language?: EmailLanguage }) {
  const t = translations[language];
  const title = t.title(athleteName);
  const plan = coach && {
    free: coach.freeAthletes,
    athletes: coach.coachAthletes,
    month: formatEuros(language, coach.monthCents),
    year: formatEuros(language, coach.yearCents),
  };
  const blocks = [
    heading(title),
    ...(plan
      ? [
          paragraph(t.free(athleteName, plan)),
          paragraph(
            coach.freeDays
              ? t.priceWithFreeDays(plan, coach.freeDays)
              : t.price(plan),
          ),
        ]
      : [paragraph(t.full(athleteName))]),
    paragraph(t.then(athleteName)),
    button({ href: url, label: plan ? t.buttonLabel : t.buttonLabelFull }),
    note(t.requestNote),
  ];
  return renderEmail({ language, title, preview: title, blocks });
}
