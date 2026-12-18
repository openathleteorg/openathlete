import type { EmailLanguage } from '@openathlete/shared';

import { button, paragraph, signature } from '../../core/blocks';
import { renderEmail } from '../../core/layout';
import { LifecycleEmail, LifecycleEmailProps, greeting } from './common';

interface Props extends LifecycleEmailProps {
  /** Days the preview lasted */
  days: number;
  /** The Coach trial is still theirs to take */
  trialAvailable: boolean;
  /** Days of the Coach trial */
  trialDays: number;
  /** Athletes the Coach plan covers */
  coachLimit: number;
  /** The Coach plan's prices, formatted for the language */
  monthPrice: string;
  yearPrice: string;
  plansUrl: string;
}

type Values = Pick<
  Props,
  'days' | 'trialDays' | 'coachLimit' | 'monthPrice' | 'yearPrice'
>;

interface Texts {
  subject: string;
  preview: string;
  body: (v: Values) => string;
  kept: string;
  trial: (v: Values) => string;
  plan: (v: Values) => string;
  cta: string;
}

/**
 * The end of the coach tools preview, given in December 2026 at the coach's
 * first athlete (none starts any more).
 * About the account's own rights, as the Coach trial's emails: what stays,
 * and how to have the tools again.
 */
const translations: Record<EmailLanguage, Texts> = {
  FR: {
    subject: 'votre aperçu des outils coach est terminé',
    preview: 'Vos athlètes et vos réglages restent en place.',
    body: (v) =>
      `Pendant ${v.days} jours, vous avez eu les outils coach d'OpenAthlete : colonnes du tableau d'équipe, seuils d'alerte, comparaisons, messages groupés et programmés. Cet aperçu vient de se terminer.`,
    kept: "Vos athlètes restent liés à vous et rien n'est supprimé : ce que vous avez réglé reste en place, et les messages programmés partent toujours. Seuls la création et les changements avec ces outils sont de nouveau verrouillés.",
    trial: (v) =>
      `Pour les retrouver, il y a le plan Coach : rien n'est prélevé pendant les ${v.trialDays} premiers jours, et vous annulez en un clic. Ensuite, il coûte ${v.monthPrice} par mois ou ${v.yearPrice} par an, jusqu'à ${v.coachLimit} athlètes.`,
    plan: (v) =>
      `Le plan Coach vous les rend, jusqu'à ${v.coachLimit} athlètes, pour ${v.monthPrice} par mois ou ${v.yearPrice} par an. C'est lui qui finance OpenAthlete.`,
    cta: 'Voir les plans',
  },
  EN: {
    subject: 'your coach tools preview has ended',
    preview: 'Your athletes and your settings stay in place.',
    body: (v) =>
      `For ${v.days} days you had OpenAthlete's coach tools: team dashboard columns, alert thresholds, comparisons, group and scheduled messages. That preview has just ended.`,
    kept: 'Your athletes stay linked to you and nothing is deleted: what you set up stays in place, and scheduled messages still go out. Only creating and changing things with these tools is locked again.',
    trial: (v) =>
      `To get them back, there is the Coach plan: nothing is charged during the first ${v.trialDays} days, and you cancel in one click. After that it costs ${v.monthPrice} a month or ${v.yearPrice} a year, for up to ${v.coachLimit} athletes.`,
    plan: (v) =>
      `The Coach plan gives them back, for up to ${v.coachLimit} athletes, at ${v.monthPrice} a month or ${v.yearPrice} a year. It is what funds OpenAthlete.`,
    cta: 'See the plans',
  },
  IT: {
    subject: "l'anteprima degli strumenti coach è terminata",
    preview: 'I tuoi atleti e le tue impostazioni restano al loro posto.',
    body: (v) =>
      `Per ${v.days} giorni hai avuto gli strumenti coach di OpenAthlete: colonne della tabella della squadra, soglie di avviso, confronti, messaggi di gruppo e programmati. L'anteprima è appena terminata.`,
    kept: 'I tuoi atleti restano collegati a te e nulla viene eliminato: ciò che hai impostato resta al suo posto e i messaggi programmati partono comunque. Solo creare e modificare con questi strumenti torna bloccato.',
    trial: (v) =>
      `Per riaverli c'è il piano Coach: nei primi ${v.trialDays} giorni non viene addebitato nulla, e annulli con un clic. Dopo costa ${v.monthPrice} al mese o ${v.yearPrice} all'anno, fino a ${v.coachLimit} atleti.`,
    plan: (v) =>
      `Il piano Coach te li restituisce, fino a ${v.coachLimit} atleti, a ${v.monthPrice} al mese o ${v.yearPrice} all'anno. È ciò che finanzia OpenAthlete.`,
    cta: 'Vedi i piani',
  },
  ES: {
    subject: 'tu vista previa de las herramientas de entrenador ha terminado',
    preview: 'Tus atletas y tus ajustes se quedan como están.',
    body: (v) =>
      `Durante ${v.days} días has tenido las herramientas de entrenador de OpenAthlete: columnas de la tabla del equipo, umbrales de alerta, comparaciones, mensajes de grupo y programados. Esa vista previa acaba de terminar.`,
    kept: 'Tus atletas siguen vinculados a ti y no se borra nada: lo que has configurado se queda como está y los mensajes programados se siguen enviando. Solo crear y cambiar cosas con estas herramientas vuelve a estar bloqueado.',
    trial: (v) =>
      `Para recuperarlas está el plan Coach: no se cobra nada durante los primeros ${v.trialDays} días, y cancelas con un clic. Después cuesta ${v.monthPrice} al mes o ${v.yearPrice} al año, hasta ${v.coachLimit} atletas.`,
    plan: (v) =>
      `El plan Coach te las devuelve, hasta ${v.coachLimit} atletas, por ${v.monthPrice} al mes o ${v.yearPrice} al año. Es lo que financia OpenAthlete.`,
    cta: 'Ver los planes',
  },
  PT_BR: {
    subject: 'sua prévia das ferramentas de treinador terminou',
    preview: 'Seus atletas e suas configurações continuam no lugar.',
    body: (v) =>
      `Durante ${v.days} dias você teve as ferramentas de treinador do OpenAthlete: colunas do painel da equipe, limites de alerta, comparações, mensagens em grupo e agendadas. Essa prévia acabou de terminar.`,
    kept: 'Seus atletas continuam vinculados a você e nada é apagado: o que você configurou continua no lugar, e as mensagens agendadas continuam sendo enviadas. Só criar e alterar com essas ferramentas volta a ficar bloqueado.',
    trial: (v) =>
      `Para tê-las de volta, há o plano Coach: nada é cobrado nos primeiros ${v.trialDays} dias, e você cancela com um clique. Depois, ele custa ${v.monthPrice} por mês ou ${v.yearPrice} por ano, até ${v.coachLimit} atletas.`,
    plan: (v) =>
      `O plano Coach as devolve, até ${v.coachLimit} atletas, por ${v.monthPrice} por mês ou ${v.yearPrice} por ano. É ele que financia o OpenAthlete.`,
    cta: 'Ver os planos',
  },
  DE: {
    subject: 'deine Vorschau der Coach-Werkzeuge ist vorbei',
    preview: 'Deine Athleten und Einstellungen bleiben bestehen.',
    body: (v) =>
      `${v.days} Tage lang hattest du die Coach-Werkzeuge von OpenAthlete: Spalten der Team-Übersicht, Warnschwellen, Vergleiche, Gruppen- und geplante Nachrichten. Diese Vorschau ist gerade zu Ende gegangen.`,
    kept: 'Deine Athleten bleiben mit dir verbunden, und nichts wird gelöscht: Was du eingerichtet hast, bleibt bestehen, und geplante Nachrichten werden weiter verschickt. Nur das Erstellen und Ändern mit diesen Werkzeugen ist wieder gesperrt.',
    trial: (v) =>
      `Um sie zurückzubekommen, gibt es den Coach-Tarif: In den ersten ${v.trialDays} Tagen wird nichts abgebucht, und du kündigst mit einem Klick. Danach kostet er ${v.monthPrice} im Monat oder ${v.yearPrice} im Jahr, für bis zu ${v.coachLimit} Athleten.`,
    plan: (v) =>
      `Der Coach-Tarif gibt sie dir zurück, für bis zu ${v.coachLimit} Athleten, zu ${v.monthPrice} im Monat oder ${v.yearPrice} im Jahr. Er finanziert OpenAthlete.`,
    cta: 'Tarife ansehen',
  },
  PL: {
    subject: 'Twój podgląd narzędzi trenera się zakończył',
    preview: 'Twoi zawodnicy i ustawienia zostają na miejscu.',
    body: (v) =>
      `Przez ${v.days} dni miałeś(-aś) narzędzia trenera OpenAthlete: kolumny tabeli zespołu, progi alertów, porównania, wiadomości grupowe i zaplanowane. Ten podgląd właśnie się zakończył.`,
    kept: 'Twoi zawodnicy pozostają z Tobą połączeni i nic nie jest usuwane: to, co masz ustawione, zostaje, a zaplanowane wiadomości nadal są wysyłane. Ponownie zablokowane jest tylko tworzenie i zmienianie za pomocą tych narzędzi.',
    trial: (v) =>
      `Aby je odzyskać, jest plan Coach: przez pierwsze ${v.trialDays} dni nic nie jest pobierane, a rezygnujesz jednym kliknięciem. Potem kosztuje ${v.monthPrice} miesięcznie lub ${v.yearPrice} rocznie, do ${v.coachLimit} zawodników.`,
    plan: (v) =>
      `Plan Coach przywraca je, do ${v.coachLimit} zawodników, za ${v.monthPrice} miesięcznie lub ${v.yearPrice} rocznie. To on finansuje OpenAthlete.`,
    cta: 'Zobacz plany',
  },
  NL: {
    subject: 'je voorproef van de coachtools is afgelopen',
    preview: 'Je atleten en je instellingen blijven staan.',
    body: (v) =>
      `${v.days} dagen lang had je de coachtools van OpenAthlete: kolommen van het teamoverzicht, waarschuwingsdrempels, vergelijkingen, groeps- en geplande berichten. Die voorproef is net afgelopen.`,
    kept: 'Je atleten blijven aan je gekoppeld en er wordt niets verwijderd: wat je hebt ingesteld blijft staan, en geplande berichten worden nog steeds verstuurd. Alleen iets aanmaken of wijzigen met deze tools gaat weer op slot.',
    trial: (v) =>
      `Om ze terug te krijgen is er het Coach-abonnement: de eerste ${v.trialDays} dagen wordt er niets afgeschreven, en je zegt op met één klik. Daarna kost het ${v.monthPrice} per maand of ${v.yearPrice} per jaar, tot ${v.coachLimit} atleten.`,
    plan: (v) =>
      `Het Coach-abonnement geeft ze je terug, tot ${v.coachLimit} atleten, voor ${v.monthPrice} per maand of ${v.yearPrice} per jaar. Het financiert OpenAthlete.`,
    cta: 'Bekijk de abonnementen',
  },
};

export function buildCoachToolsPreviewEndedEmail(props: Props): LifecycleEmail {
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
        paragraph(t.body(props)),
        paragraph(t.kept),
        paragraph(props.trialAvailable ? t.trial(props) : t.plan(props)),
        button({ href: props.plansUrl, label: t.cta }),
        signature(props.signature),
      ],
    }),
  };
}
