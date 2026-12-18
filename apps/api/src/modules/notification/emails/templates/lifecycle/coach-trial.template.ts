import type { EmailLanguage } from '@openathlete/shared';

import { button, paragraph, signature } from '../../core/blocks';
import { formatDay } from '../../core/format';
import { renderEmail } from '../../core/layout';
import { LifecycleEmail, LifecycleEmailProps, greeting } from './common';

interface Props extends LifecycleEmailProps {
  /** Last day of the trial */
  endsOn: Date;
  /** Athletes a free account may coach */
  freeLimit: number;
  /** Athletes the Coach plan covers */
  coachLimit: number;
  /** Athletes the coach follows now, on their own or through clubs */
  athletes: number;
  /** The Coach plan's prices, formatted for the language */
  monthPrice: string;
  yearPrice: string;
  plansUrl: string;
}

type Values = Omit<Props, keyof LifecycleEmailProps | 'endsOn'> & {
  date: string;
};

interface Texts {
  started: {
    subject: string;
    preview: string;
    body: (v: Values) => string;
    during: (v: Values) => string;
    after: (v: Values) => string;
    cta: string;
  };
  ending: {
    subject: (v: Values) => string;
    preview: string;
    body: (v: Values) => string;
    /** The coach has more athletes than the free plan covers */
    over: (v: Values) => string;
    within: (v: Values) => string;
    offer: (v: Values) => string;
    cta: string;
  };
  /** A plan taken with days without a charge: five days before the first */
  firstCharge: {
    subject: (v: ChargeValues) => string;
    preview: string;
    body: (v: ChargeValues) => string;
    keep: string;
    stop: (v: ChargeValues) => string;
    cta: string;
  };
}

interface ChargeProps extends LifecycleEmailProps {
  /** Day of the first charge */
  chargedOn: Date;
  /** "Coach" or "Coach Pro" */
  plan: string;
  /** What is charged, formatted for the language */
  amount: string;
  yearly: boolean;
  freeLimit: number;
  settingsUrl: string;
}

type ChargeValues = Pick<
  ChargeProps,
  'plan' | 'amount' | 'yearly' | 'freeLimit'
> & { date: string };

/**
 * The two emails of the Coach trial: when it starts, often because an
 * athlete accepted an invitation while the coach was away, and five days
 * before it ends. Both say what a trial without a card means: nothing is
 * charged, the athletes stay.
 */
const translations: Record<EmailLanguage, Texts> = {
  FR: {
    started: {
      subject: 'votre essai Coach a commencé',
      preview: '30 jours, sans carte : rien ne sera prélevé.',
      body: (v) =>
        `Sur OpenAthlete, le coaching est gratuit jusqu'à ${v.freeLimit} athlètes. Au-delà, c'est le plan Coach, et il vient de démarrer pour vous à l'essai : gratuitement, jusqu'au ${v.date}, sans carte. Rien ne sera prélevé à la fin.`,
      during: (v) =>
        `Pendant l'essai, vous pouvez coacher jusqu'à ${v.coachLimit} athlètes et utiliser les outils coach : tableau d'équipe, seuils, comparaisons, messages groupés et programmés. Vos athlètes ne paient rien.`,
      after: (v) =>
        `Après l'essai, vos athlètes restent liés à vous et rien n'est supprimé. Sans plan Coach, vous ne pourrez simplement plus en ajouter au-delà de ${v.freeLimit}, et les outils coach se verrouilleront de nouveau.`,
      cta: 'Voir les plans',
    },
    ending: {
      subject: (v) => `votre essai Coach se termine le ${v.date}`,
      preview: 'Vos athlètes restent, et rien ne sera prélevé.',
      body: (v) =>
        `Votre essai du plan Coach se termine le ${v.date}. Rien ne sera prélevé : aucune carte n'est enregistrée.`,
      over: (v) =>
        `Vous coachez ${v.athletes} athlètes. Ils restent tous liés à vous après l'essai. Sans plan Coach, vous ne pourrez plus en ajouter, et les outils coach se verrouilleront de nouveau ; ce que vous avez réglé reste en place.`,
      within: (v) =>
        `Après l'essai, le coaching reste gratuit jusqu'à ${v.freeLimit} athlètes. Les outils coach se verrouilleront de nouveau ; ce que vous avez réglé reste en place.`,
      offer: (v) =>
        `Le plan Coach coûte ${v.monthPrice} par mois ou ${v.yearPrice} par an, jusqu'à ${v.coachLimit} athlètes. C'est lui qui finance OpenAthlete.`,
      cta: 'Voir les plans',
    },
    firstCharge: {
      subject: (v) =>
        `premier prélèvement de votre plan ${v.plan} le ${v.date}`,
      preview: 'Rien à faire pour continuer. Pour arrêter, un clic suffit.',
      body: (v) =>
        `Vos jours sans prélèvement se terminent : le ${v.date}, votre plan ${v.plan} sera prélevé pour la première fois, ${v.amount}, puis la même somme chaque ${v.yearly ? 'année' : 'mois'}.`,
      keep: "Pour continuer, il n'y a rien à faire : vos athlètes et vos outils coach restent tels quels.",
      stop: (v) =>
        `Pour arrêter avant cette date, résiliez en un clic depuis Paramètres > Abonnement. Vos athlètes restent liés à vous ; au-delà de ${v.freeLimit}, vous ne pourrez simplement plus en ajouter, et les outils coach se verrouilleront.`,
      cta: 'Gérer mon abonnement',
    },
  },
  EN: {
    started: {
      subject: 'your Coach trial has started',
      preview: '30 days, no card: nothing will be charged.',
      body: (v) =>
        `On OpenAthlete, coaching is free up to ${v.freeLimit} athletes. Beyond that comes the Coach plan, and it has just started for you as a trial: free until ${v.date}, with no card. Nothing will be charged at the end.`,
      during: (v) =>
        `During the trial you can coach up to ${v.coachLimit} athletes and use the coach tools: team dashboard, thresholds, comparisons, group and scheduled messages. Your athletes pay nothing.`,
      after: (v) =>
        `After the trial your athletes stay linked to you and nothing is deleted. Without a Coach plan you simply cannot add more beyond ${v.freeLimit}, and the coach tools lock again.`,
      cta: 'See the plans',
    },
    ending: {
      subject: (v) => `your Coach trial ends on ${v.date}`,
      preview: 'Your athletes stay, and nothing will be charged.',
      body: (v) =>
        `Your trial of the Coach plan ends on ${v.date}. Nothing will be charged: there is no card on file.`,
      over: (v) =>
        `You coach ${v.athletes} athletes. They all stay linked to you after the trial. Without a Coach plan you cannot add more, and the coach tools lock again; what you have set up stays in place.`,
      within: (v) =>
        `After the trial, coaching stays free up to ${v.freeLimit} athletes. The coach tools lock again; what you have set up stays in place.`,
      offer: (v) =>
        `The Coach plan costs ${v.monthPrice} a month or ${v.yearPrice} a year, for up to ${v.coachLimit} athletes. It is what funds OpenAthlete.`,
      cta: 'See the plans',
    },
    firstCharge: {
      subject: (v) => `first charge for your ${v.plan} plan on ${v.date}`,
      preview: 'Nothing to do to continue. To stop, one click is enough.',
      body: (v) =>
        `Your days without a charge are ending: on ${v.date}, your ${v.plan} plan will be charged for the first time, ${v.amount}, then the same amount every ${v.yearly ? 'year' : 'month'}.`,
      keep: 'To continue, there is nothing to do: your athletes and your coach tools stay as they are.',
      stop: (v) =>
        `To stop before that date, cancel in one click from Settings > Subscription. Your athletes stay linked to you; beyond ${v.freeLimit}, you simply cannot add more, and the coach tools lock.`,
      cta: 'Manage my subscription',
    },
  },
  IT: {
    started: {
      subject: 'la tua prova Coach è iniziata',
      preview: '30 giorni, senza carta: non verrà addebitato nulla.',
      body: (v) =>
        `Su OpenAthlete allenare è gratuito fino a ${v.freeLimit} atleti. Oltre c'è il piano Coach, che è appena partito per te in prova: gratis fino al ${v.date}, senza carta. Alla fine non verrà addebitato nulla.`,
      during: (v) =>
        `Durante la prova puoi seguire fino a ${v.coachLimit} atleti e usare gli strumenti coach: tabella della squadra, soglie, confronti, messaggi di gruppo e programmati. I tuoi atleti non pagano nulla.`,
      after: (v) =>
        `Dopo la prova i tuoi atleti restano collegati a te e nulla viene eliminato. Senza piano Coach non potrai semplicemente aggiungerne altri oltre ${v.freeLimit}, e gli strumenti coach torneranno bloccati.`,
      cta: 'Vedi i piani',
    },
    ending: {
      subject: (v) => `la tua prova Coach termina il ${v.date}`,
      preview: 'I tuoi atleti restano, e non verrà addebitato nulla.',
      body: (v) =>
        `La tua prova del piano Coach termina il ${v.date}. Non verrà addebitato nulla: non c'è nessuna carta registrata.`,
      over: (v) =>
        `Segui ${v.athletes} atleti. Restano tutti collegati a te dopo la prova. Senza piano Coach non potrai aggiungerne altri, e gli strumenti coach torneranno bloccati; ciò che hai impostato resta al suo posto.`,
      within: (v) =>
        `Dopo la prova, allenare resta gratuito fino a ${v.freeLimit} atleti. Gli strumenti coach torneranno bloccati; ciò che hai impostato resta al suo posto.`,
      offer: (v) =>
        `Il piano Coach costa ${v.monthPrice} al mese o ${v.yearPrice} all'anno, fino a ${v.coachLimit} atleti. È ciò che finanzia OpenAthlete.`,
      cta: 'Vedi i piani',
    },
    firstCharge: {
      subject: (v) => `primo addebito del tuo piano ${v.plan} il ${v.date}`,
      preview:
        'Per continuare non devi fare nulla. Per fermarti basta un clic.',
      body: (v) =>
        `I tuoi giorni senza addebito stanno per finire: il ${v.date} il tuo piano ${v.plan} verrà addebitato per la prima volta, ${v.amount}, poi la stessa cifra ogni ${v.yearly ? 'anno' : 'mese'}.`,
      keep: 'Per continuare non devi fare nulla: i tuoi atleti e gli strumenti del coach restano come sono.',
      stop: (v) =>
        `Per fermarti prima di quella data, disdici con un clic da Impostazioni > Abbonamento. I tuoi atleti restano collegati a te; oltre ${v.freeLimit} non potrai semplicemente aggiungerne altri, e gli strumenti del coach si bloccheranno.`,
      cta: 'Gestisci il mio abbonamento',
    },
  },
  ES: {
    started: {
      subject: 'tu prueba de Coach ha empezado',
      preview: '30 días, sin tarjeta: no se cobrará nada.',
      body: (v) =>
        `En OpenAthlete, entrenar a otros es gratis hasta ${v.freeLimit} atletas. A partir de ahí está el plan Coach, que acaba de empezar para ti en prueba: gratis hasta el ${v.date}, sin tarjeta. Al final no se cobrará nada.`,
      during: (v) =>
        `Durante la prueba puedes entrenar hasta ${v.coachLimit} atletas y usar las herramientas de entrenador: tabla del equipo, umbrales, comparaciones, mensajes de grupo y programados. Tus atletas no pagan nada.`,
      after: (v) =>
        `Después de la prueba, tus atletas siguen vinculados a ti y no se borra nada. Sin plan Coach, simplemente no podrás añadir más allá de ${v.freeLimit}, y las herramientas de entrenador volverán a bloquearse.`,
      cta: 'Ver los planes',
    },
    ending: {
      subject: (v) => `tu prueba de Coach termina el ${v.date}`,
      preview: 'Tus atletas se quedan, y no se cobrará nada.',
      body: (v) =>
        `Tu prueba del plan Coach termina el ${v.date}. No se cobrará nada: no hay ninguna tarjeta registrada.`,
      over: (v) =>
        `Entrenas a ${v.athletes} atletas. Todos siguen vinculados a ti después de la prueba. Sin plan Coach no podrás añadir más, y las herramientas de entrenador volverán a bloquearse; lo que has configurado se queda como está.`,
      within: (v) =>
        `Después de la prueba, entrenar sigue siendo gratis hasta ${v.freeLimit} atletas. Las herramientas de entrenador volverán a bloquearse; lo que has configurado se queda como está.`,
      offer: (v) =>
        `El plan Coach cuesta ${v.monthPrice} al mes o ${v.yearPrice} al año, hasta ${v.coachLimit} atletas. Es lo que financia OpenAthlete.`,
      cta: 'Ver los planes',
    },
    firstCharge: {
      subject: (v) => `primer cobro de tu plan ${v.plan} el ${v.date}`,
      preview:
        'Para seguir no tienes que hacer nada. Para parar, basta un clic.',
      body: (v) =>
        `Tus días sin cobro terminan: el ${v.date} se cobrará tu plan ${v.plan} por primera vez, ${v.amount}, y después la misma cantidad cada ${v.yearly ? 'año' : 'mes'}.`,
      keep: 'Para seguir no tienes que hacer nada: tus atletas y tus herramientas de entrenador siguen como están.',
      stop: (v) =>
        `Para parar antes de esa fecha, cancela con un clic desde Ajustes > Suscripción. Tus atletas siguen vinculados a ti; por encima de ${v.freeLimit}, simplemente no podrás añadir más, y las herramientas de entrenador se bloquearán.`,
      cta: 'Gestionar mi suscripción',
    },
  },
  PT_BR: {
    started: {
      subject: 'seu teste do Coach começou',
      preview: '30 dias, sem cartão: nada será cobrado.',
      body: (v) =>
        `No OpenAthlete, treinar outras pessoas é gratuito até ${v.freeLimit} atletas. Além disso há o plano Coach, que acabou de começar para você em teste: grátis até ${v.date}, sem cartão. Nada será cobrado no final.`,
      during: (v) =>
        `Durante o teste, você pode treinar até ${v.coachLimit} atletas e usar as ferramentas de treinador: painel da equipe, limites, comparações, mensagens em grupo e agendadas. Seus atletas não pagam nada.`,
      after: (v) =>
        `Depois do teste, seus atletas continuam vinculados a você e nada é apagado. Sem o plano Coach, você apenas não poderá adicionar mais além de ${v.freeLimit}, e as ferramentas de treinador voltarão a ficar bloqueadas.`,
      cta: 'Ver os planos',
    },
    ending: {
      subject: (v) => `seu teste do Coach termina em ${v.date}`,
      preview: 'Seus atletas ficam, e nada será cobrado.',
      body: (v) =>
        `Seu teste do plano Coach termina em ${v.date}. Nada será cobrado: não há nenhum cartão cadastrado.`,
      over: (v) =>
        `Você treina ${v.athletes} atletas. Todos continuam vinculados a você depois do teste. Sem o plano Coach, você não poderá adicionar mais, e as ferramentas de treinador voltarão a ficar bloqueadas; o que você configurou continua no lugar.`,
      within: (v) =>
        `Depois do teste, treinar continua gratuito até ${v.freeLimit} atletas. As ferramentas de treinador voltarão a ficar bloqueadas; o que você configurou continua no lugar.`,
      offer: (v) =>
        `O plano Coach custa ${v.monthPrice} por mês ou ${v.yearPrice} por ano, até ${v.coachLimit} atletas. É ele que financia o OpenAthlete.`,
      cta: 'Ver os planos',
    },
    firstCharge: {
      subject: (v) => `primeira cobrança do seu plano ${v.plan} em ${v.date}`,
      preview:
        'Para continuar, não é preciso fazer nada. Para parar, basta um clique.',
      body: (v) =>
        `Seus dias sem cobrança estão terminando: em ${v.date}, seu plano ${v.plan} será cobrado pela primeira vez, ${v.amount}, e depois o mesmo valor a cada ${v.yearly ? 'ano' : 'mês'}.`,
      keep: 'Para continuar, não é preciso fazer nada: seus atletas e suas ferramentas de treinador ficam como estão.',
      stop: (v) =>
        `Para parar antes dessa data, cancele com um clique em Configurações > Assinatura. Seus atletas continuam vinculados a você; acima de ${v.freeLimit}, você apenas não poderá adicionar outros, e as ferramentas de treinador serão bloqueadas.`,
      cta: 'Gerenciar minha assinatura',
    },
  },
  DE: {
    started: {
      subject: 'dein Coach-Test hat begonnen',
      preview: '30 Tage, ohne Karte: Es wird nichts abgebucht.',
      body: (v) =>
        `Bei OpenAthlete ist Coaching bis zu ${v.freeLimit} Athleten kostenlos. Darüber gibt es den Coach-Tarif, und er hat für dich gerade als Test begonnen: kostenlos bis zum ${v.date}, ohne Karte. Am Ende wird nichts abgebucht.`,
      during: (v) =>
        `Während des Tests kannst du bis zu ${v.coachLimit} Athleten betreuen und die Coach-Werkzeuge nutzen: Team-Übersicht, Schwellen, Vergleiche, Gruppen- und geplante Nachrichten. Deine Athleten zahlen nichts.`,
      after: (v) =>
        `Nach dem Test bleiben deine Athleten mit dir verbunden, und nichts wird gelöscht. Ohne Coach-Tarif kannst du lediglich keine weiteren über ${v.freeLimit} hinaus hinzufügen, und die Coach-Werkzeuge werden wieder gesperrt.`,
      cta: 'Tarife ansehen',
    },
    ending: {
      subject: (v) => `dein Coach-Test endet am ${v.date}`,
      preview: 'Deine Athleten bleiben, und es wird nichts abgebucht.',
      body: (v) =>
        `Dein Test des Coach-Tarifs endet am ${v.date}. Es wird nichts abgebucht: Es ist keine Karte hinterlegt.`,
      over: (v) =>
        `Du betreust ${v.athletes} Athleten. Sie bleiben nach dem Test alle mit dir verbunden. Ohne Coach-Tarif kannst du keine weiteren hinzufügen, und die Coach-Werkzeuge werden wieder gesperrt; was du eingerichtet hast, bleibt bestehen.`,
      within: (v) =>
        `Nach dem Test bleibt Coaching bis zu ${v.freeLimit} Athleten kostenlos. Die Coach-Werkzeuge werden wieder gesperrt; was du eingerichtet hast, bleibt bestehen.`,
      offer: (v) =>
        `Der Coach-Tarif kostet ${v.monthPrice} im Monat oder ${v.yearPrice} im Jahr, für bis zu ${v.coachLimit} Athleten. Er finanziert OpenAthlete.`,
      cta: 'Tarife ansehen',
    },
    firstCharge: {
      subject: (v) => `erste Abbuchung für deinen ${v.plan}-Tarif am ${v.date}`,
      preview:
        'Zum Weitermachen ist nichts zu tun. Zum Beenden genügt ein Klick.',
      body: (v) =>
        `Deine Tage ohne Abbuchung enden: Am ${v.date} wird dein ${v.plan}-Tarif zum ersten Mal abgebucht, ${v.amount}, danach derselbe Betrag jedes ${v.yearly ? 'Jahr' : 'Monat'}.`,
      keep: 'Zum Weitermachen ist nichts zu tun: Deine Athleten und deine Coach-Werkzeuge bleiben, wie sie sind.',
      stop: (v) =>
        `Um vorher aufzuhören, kündige mit einem Klick unter Einstellungen > Abonnement. Deine Athleten bleiben mit dir verbunden; über ${v.freeLimit} hinaus kannst du lediglich keine weiteren hinzufügen, und die Coach-Werkzeuge werden gesperrt.`,
      cta: 'Mein Abonnement verwalten',
    },
  },
  PL: {
    started: {
      subject: 'Twój okres próbny Coach się rozpoczął',
      preview: '30 dni, bez karty: nic nie zostanie pobrane.',
      body: (v) =>
        `W OpenAthlete prowadzenie zawodników jest bezpłatne do ${v.freeLimit} osób. Powyżej jest plan Coach, który właśnie rozpoczął się dla Ciebie na próbę: bezpłatnie do ${v.date}, bez karty. Na koniec nic nie zostanie pobrane.`,
      during: (v) =>
        `W okresie próbnym możesz prowadzić do ${v.coachLimit} zawodników i korzystać z narzędzi trenera: tabeli zespołu, progów, porównań, wiadomości grupowych i zaplanowanych. Twoi zawodnicy nic nie płacą.`,
      after: (v) =>
        `Po okresie próbnym Twoi zawodnicy pozostają z Tobą połączeni i nic nie jest usuwane. Bez planu Coach po prostu nie dodasz kolejnych powyżej ${v.freeLimit}, a narzędzia trenera znów zostaną zablokowane.`,
      cta: 'Zobacz plany',
    },
    ending: {
      subject: (v) => `Twój okres próbny Coach kończy się ${v.date}`,
      preview: 'Twoi zawodnicy zostają, i nic nie zostanie pobrane.',
      body: (v) =>
        `Twój okres próbny planu Coach kończy się ${v.date}. Nic nie zostanie pobrane: nie ma zapisanej żadnej karty.`,
      over: (v) =>
        `Liczba zawodników, których prowadzisz: ${v.athletes}. Po okresie próbnym wszyscy pozostają z Tobą połączeni. Bez planu Coach nie dodasz kolejnych, a narzędzia trenera znów zostaną zablokowane; to, co masz ustawione, zostaje.`,
      within: (v) =>
        `Po okresie próbnym prowadzenie zawodników pozostaje bezpłatne do ${v.freeLimit} osób. Narzędzia trenera znów zostaną zablokowane; to, co masz ustawione, zostaje.`,
      offer: (v) =>
        `Plan Coach kosztuje ${v.monthPrice} miesięcznie lub ${v.yearPrice} rocznie, do ${v.coachLimit} zawodników. To on finansuje OpenAthlete.`,
      cta: 'Zobacz plany',
    },
    firstCharge: {
      subject: (v) => `pierwsza płatność za plan ${v.plan}: ${v.date}`,
      preview:
        'Aby kontynuować, nie musisz nic robić. Aby przerwać, wystarczy jedno kliknięcie.',
      body: (v) =>
        `Twoje dni bez opłat dobiegają końca: ${v.date} po raz pierwszy pobierzemy opłatę za plan ${v.plan}, ${v.amount}, a potem tę samą kwotę co ${v.yearly ? 'rok' : 'miesiąc'}.`,
      keep: 'Aby kontynuować, nie musisz nic robić: Twoi zawodnicy i narzędzia trenera zostają bez zmian.',
      stop: (v) =>
        `Aby przerwać przed tą datą, zrezygnuj jednym kliknięciem w Ustawienia > Subskrypcja. Twoi zawodnicy pozostają z Tobą połączeni; powyżej ${v.freeLimit} po prostu nie dodasz kolejnych, a narzędzia trenera zostaną zablokowane.`,
      cta: 'Zarządzaj subskrypcją',
    },
  },
  NL: {
    started: {
      subject: 'je Coach-proefperiode is begonnen',
      preview: '30 dagen, zonder kaart: er wordt niets afgeschreven.',
      body: (v) =>
        `Bij OpenAthlete is coachen gratis tot ${v.freeLimit} atleten. Daarboven is er het Coach-abonnement, en dat is net voor jou op proef gestart: gratis tot ${v.date}, zonder kaart. Aan het eind wordt er niets afgeschreven.`,
      during: (v) =>
        `Tijdens de proefperiode kun je tot ${v.coachLimit} atleten coachen en de coachtools gebruiken: teamoverzicht, drempels, vergelijkingen, groeps- en geplande berichten. Je atleten betalen niets.`,
      after: (v) =>
        `Na de proefperiode blijven je atleten aan je gekoppeld en wordt er niets verwijderd. Zonder Coach-abonnement kun je er alleen geen meer toevoegen boven de ${v.freeLimit}, en de coachtools gaan weer op slot.`,
      cta: 'Bekijk de abonnementen',
    },
    ending: {
      subject: (v) => `je Coach-proefperiode eindigt op ${v.date}`,
      preview: 'Je atleten blijven, en er wordt niets afgeschreven.',
      body: (v) =>
        `Je proefperiode van het Coach-abonnement eindigt op ${v.date}. Er wordt niets afgeschreven: er is geen kaart opgeslagen.`,
      over: (v) =>
        `Je coacht ${v.athletes} atleten. Ze blijven na de proefperiode allemaal aan je gekoppeld. Zonder Coach-abonnement kun je er geen meer toevoegen, en de coachtools gaan weer op slot; wat je hebt ingesteld blijft staan.`,
      within: (v) =>
        `Na de proefperiode blijft coachen gratis tot ${v.freeLimit} atleten. De coachtools gaan weer op slot; wat je hebt ingesteld blijft staan.`,
      offer: (v) =>
        `Het Coach-abonnement kost ${v.monthPrice} per maand of ${v.yearPrice} per jaar, tot ${v.coachLimit} atleten. Het financiert OpenAthlete.`,
      cta: 'Bekijk de abonnementen',
    },
    firstCharge: {
      subject: (v) =>
        `eerste afschrijving voor je ${v.plan}-abonnement op ${v.date}`,
      preview:
        'Om door te gaan hoef je niets te doen. Stoppen kan met één klik.',
      body: (v) =>
        `Je dagen zonder afschrijving lopen af: op ${v.date} wordt je ${v.plan}-abonnement voor het eerst afgeschreven, ${v.amount}, daarna elk${v.yearly ? ' jaar' : 'e maand'} hetzelfde bedrag.`,
      keep: 'Om door te gaan hoef je niets te doen: je atleten en je coachtools blijven zoals ze zijn.',
      stop: (v) =>
        `Om vóór die datum te stoppen, zeg je met één klik op via Instellingen > Abonnement. Je atleten blijven aan je gekoppeld; boven ${v.freeLimit} kun je er alleen geen meer toevoegen, en de coachtools worden vergrendeld.`,
      cta: 'Mijn abonnement beheren',
    },
  },
};

function valuesOf(props: Props): Values {
  return {
    date: formatDay(props.language, props.endsOn),
    freeLimit: props.freeLimit,
    coachLimit: props.coachLimit,
    athletes: props.athletes,
    monthPrice: props.monthPrice,
    yearPrice: props.yearPrice,
    plansUrl: props.plansUrl,
  };
}

/** The trial started, by the coach's hand or because an athlete joined */
export function buildCoachTrialStartedEmail(props: Props): LifecycleEmail {
  const t = translations[props.language].started;
  const values = valuesOf(props);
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
        paragraph(t.body(values)),
        paragraph(t.during(values)),
        paragraph(t.after(values)),
        button({ href: props.plansUrl, label: t.cta }),
        signature(props.signature),
      ],
    }),
  };
}

/** Five days before the trial ends */
export function buildCoachTrialEndingEmail(props: Props): LifecycleEmail {
  const t = translations[props.language].ending;
  const values = valuesOf(props);
  const subject = t.subject(values);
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
        paragraph(t.body(values)),
        paragraph(
          props.athletes > props.freeLimit ? t.over(values) : t.within(values),
        ),
        paragraph(t.offer(values)),
        button({ href: props.plansUrl, label: t.cta }),
        signature(props.signature),
      ],
    }),
  };
}

/** Five days before the first charge of a plan taken with days without one */
export function buildCoachFirstChargeEmail(props: ChargeProps): LifecycleEmail {
  const t = translations[props.language].firstCharge;
  const values: ChargeValues = {
    date: formatDay(props.language, props.chargedOn),
    plan: props.plan,
    amount: props.amount,
    yearly: props.yearly,
    freeLimit: props.freeLimit,
  };
  const subject = t.subject(values);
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
        paragraph(t.body(values)),
        paragraph(t.keep),
        paragraph(t.stop(values)),
        button({ href: props.settingsUrl, label: t.cta }),
        signature(props.signature),
      ],
    }),
  };
}
