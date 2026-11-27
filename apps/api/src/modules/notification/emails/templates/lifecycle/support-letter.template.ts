import type { EmailLanguage } from '@openathlete/shared';

import { button, paragraph, signature } from '../../core/blocks';
import { formatNumber } from '../../core/format';
import { renderEmail } from '../../core/layout';
import { LifecycleEmail, LifecycleEmailProps, greeting } from './common';

/**
 * The letter of the support campaign, once a year: a personal word from
 * whoever signs, what the app did for the reader this year, who pays for
 * it, and one ask. The app shows the same letter in full screen
 * (support_letter_* in the web catalogs): change both together.
 */
const translations = {
  FR: {
    subject: 'Pourquoi OpenAthlete ne vous montrera jamais de pub',
    intro:
      "Je suis Tristan. Je développe OpenAthlete seul, depuis Grenoble. Pas d'investisseur, pas de pub, pas de revente de données, et ça ne changera pas.",
    synced: (count: string) =>
      `Cette année, OpenAthlete a synchronisé ${count} de vos activités.`,
    funded:
      "Les serveurs, la synchro Garmin, COROS et Suunto, et le temps que j'y passe sont financés par une poignée de Supporters.",
    coverage: (pct: number) =>
      `Ils couvrent aujourd'hui ${pct}\u00a0% des frais.`,
    ask: (nextYear: number) =>
      `Si OpenAthlete vous a été utile cette saison, aidez-le à rester libre en ${nextYear}.`,
    priceYear: (year: string) => `${year} pour l'année.`,
    priceYearOrOnce: (year: string, once: string) =>
      `${year} pour l'année, ou ${once} une seule fois, sans abonnement.`,
    cta: (nextYear: number) => `Je soutiens OpenAthlete pour ${nextYear}`,
    thanks: "Merci d'être là,",
  },
  EN: {
    subject: 'Why OpenAthlete will never show you an ad',
    intro:
      "I'm Tristan. I build OpenAthlete on my own, from Grenoble. No investors, no ads, no data sold, and that will not change.",
    synced: (count: string) =>
      `This year, OpenAthlete synced ${count} of your activities.`,
    funded:
      'The servers, the Garmin, COROS and Suunto sync, and the time I put into it are paid for by a handful of Supporters.',
    coverage: (pct: number) => `Today they cover ${pct}% of the costs.`,
    ask: (nextYear: number) =>
      `If OpenAthlete was useful to you this season, help it stay independent in ${nextYear}.`,
    priceYear: (year: string) => `${year} for the year.`,
    priceYearOrOnce: (year: string, once: string) =>
      `${year} for the year, or ${once} just once, with no subscription.`,
    cta: (nextYear: number) => `I support OpenAthlete for ${nextYear}`,
    thanks: 'Thank you for being here,',
  },
  IT: {
    subject: 'Perché OpenAthlete non ti mostrerà mai pubblicità',
    intro:
      'Sono Tristan. Sviluppo OpenAthlete da solo, da Grenoble. Nessun investitore, nessuna pubblicità, nessuna vendita di dati, e non cambierà.',
    synced: (count: string) =>
      `Quest'anno OpenAthlete ha sincronizzato ${count} delle tue attività.`,
    funded:
      'I server, la sincronizzazione con Garmin, COROS e Suunto e il tempo che ci dedico sono finanziati da una manciata di Supporter.',
    coverage: (pct: number) => `Oggi coprono il ${pct}% dei costi.`,
    ask: (nextYear: number) =>
      `Se OpenAthlete ti è stato utile in questa stagione, aiutalo a restare indipendente nel ${nextYear}.`,
    priceYear: (year: string) => `${year} per l'anno.`,
    priceYearOrOnce: (year: string, once: string) =>
      `${year} per l'anno, oppure ${once} una volta sola, senza abbonamento.`,
    cta: (nextYear: number) => `Sostengo OpenAthlete per il ${nextYear}`,
    thanks: 'Grazie di esserci,',
  },
  ES: {
    subject: 'Por qué OpenAthlete nunca te mostrará publicidad',
    intro:
      'Soy Tristan. Desarrollo OpenAthlete yo solo, desde Grenoble. Sin inversores, sin publicidad, sin venta de datos, y eso no va a cambiar.',
    synced: (count: string) =>
      `Este año, OpenAthlete ha sincronizado ${count} de tus actividades.`,
    funded:
      'Los servidores, la sincronización con Garmin, COROS y Suunto y el tiempo que le dedico los financia un puñado de Supporters.',
    coverage: (pct: number) => `Hoy cubren el ${pct}\u00a0% de los gastos.`,
    ask: (nextYear: number) =>
      `Si OpenAthlete te ha sido útil esta temporada, ayúdale a seguir siendo independiente en ${nextYear}.`,
    priceYear: (year: string) => `${year} por el año.`,
    priceYearOrOnce: (year: string, once: string) =>
      `${year} por el año, o ${once} una sola vez, sin suscripción.`,
    cta: (nextYear: number) => `Apoyo a OpenAthlete en ${nextYear}`,
    thanks: 'Gracias por estar aquí,',
  },
  PT_BR: {
    subject: 'Por que o OpenAthlete nunca vai mostrar anúncios para você',
    intro:
      'Sou o Tristan. Desenvolvo o OpenAthlete sozinho, de Grenoble. Sem investidores, sem anúncios, sem venda de dados, e isso não vai mudar.',
    synced: (count: string) =>
      `Este ano, o OpenAthlete sincronizou ${count} das suas atividades.`,
    funded:
      'Os servidores, a sincronização com Garmin, COROS e Suunto e o tempo que dedico a isso são financiados por um punhado de Supporters.',
    coverage: (pct: number) => `Hoje eles cobrem ${pct}% dos custos.`,
    ask: (nextYear: number) =>
      `Se o OpenAthlete foi útil para você nesta temporada, ajude-o a continuar independente em ${nextYear}.`,
    priceYear: (year: string) => `${year} pelo ano.`,
    priceYearOrOnce: (year: string, once: string) =>
      `${year} pelo ano, ou ${once} uma única vez, sem assinatura.`,
    cta: (nextYear: number) => `Eu apoio o OpenAthlete em ${nextYear}`,
    thanks: 'Obrigado por estar aqui,',
  },
  DE: {
    subject: 'Warum OpenAthlete dir nie Werbung zeigen wird',
    intro:
      'Ich bin Tristan. Ich entwickle OpenAthlete allein, von Grenoble aus. Keine Investoren, keine Werbung, kein Verkauf von Daten, und das bleibt so.',
    synced: (count: string) =>
      `Dieses Jahr hat OpenAthlete ${count} deiner Aktivitäten synchronisiert.`,
    funded:
      'Die Server, die Synchronisierung mit Garmin, COROS und Suunto und die Zeit, die ich hineinstecke, werden von einer Handvoll Supportern finanziert.',
    coverage: (pct: number) => `Heute decken sie ${pct}\u00a0% der Kosten.`,
    ask: (nextYear: number) =>
      `Wenn OpenAthlete dir in dieser Saison geholfen hat, hilf ihm, ${nextYear} unabhängig zu bleiben.`,
    priceYear: (year: string) => `${year} für das Jahr.`,
    priceYearOrOnce: (year: string, once: string) =>
      `${year} für das Jahr oder ${once} einmalig, ohne Abo.`,
    cta: (nextYear: number) => `Ich unterstütze OpenAthlete für ${nextYear}`,
    thanks: 'Danke, dass du dabei bist,',
  },
  PL: {
    subject: 'Dlaczego OpenAthlete nigdy nie pokaże Ci reklamy',
    intro:
      'Jestem Tristan. Rozwijam OpenAthlete sam, z Grenoble. Bez inwestorów, bez reklam, bez sprzedaży danych, i to się nie zmieni.',
    synced: (count: string) =>
      `W tym roku OpenAthlete zsynchronizował ${count} Twoich aktywności.`,
    funded:
      'Serwery, synchronizację z Garmin, COROS i Suunto oraz czas, który temu poświęcam, finansuje garstka Supporterów.',
    coverage: (pct: number) => `Dziś pokrywają ${pct}% kosztów.`,
    ask: (nextYear: number) =>
      `Jeśli OpenAthlete przydał Ci się w tym sezonie, pomóż mu pozostać niezależnym w ${nextYear} roku.`,
    priceYear: (year: string) => `${year} za rok.`,
    priceYearOrOnce: (year: string, once: string) =>
      `${year} za rok albo ${once} jednorazowo, bez subskrypcji.`,
    cta: (nextYear: number) => `Wspieram OpenAthlete na ${nextYear} rok`,
    thanks: 'Dziękuję, że jesteś,',
  },
  NL: {
    subject: 'Waarom OpenAthlete je nooit reclame zal tonen',
    intro:
      'Ik ben Tristan. Ik ontwikkel OpenAthlete in mijn eentje, vanuit Grenoble. Geen investeerders, geen advertenties, geen verkoop van gegevens, en dat blijft zo.',
    synced: (count: string) =>
      `Dit jaar heeft OpenAthlete ${count} van je activiteiten gesynchroniseerd.`,
    funded:
      'De servers, de synchronisatie met Garmin, COROS en Suunto en de tijd die ik erin steek, worden betaald door een handvol Supporters.',
    coverage: (pct: number) => `Vandaag dekken ze ${pct}% van de kosten.`,
    ask: (nextYear: number) =>
      `Als OpenAthlete je dit seizoen heeft geholpen, help het dan om in ${nextYear} onafhankelijk te blijven.`,
    priceYear: (year: string) => `${year} voor het jaar.`,
    priceYearOrOnce: (year: string, once: string) =>
      `${year} voor het jaar, of ${once} eenmalig, zonder abonnement.`,
    cta: (nextYear: number) => `Ik steun OpenAthlete voor ${nextYear}`,
    thanks: 'Bedankt dat je er bent,',
  },
} satisfies Record<EmailLanguage, unknown>;

/** Why the letter came, at its foot, whichever list it went to */
export const SUPPORT_LETTER_REASON: Record<EmailLanguage, string> = {
  FR: 'Vous recevez ce mail une fois par an parce que vous utilisez OpenAthlete.',
  EN: 'You get this email once a year because you use OpenAthlete.',
  IT: "Ricevi questa email una volta all'anno perché usi OpenAthlete.",
  ES: 'Recibes este correo una vez al año porque usas OpenAthlete.',
  PT_BR: 'Você recebe este e-mail uma vez por ano porque usa o OpenAthlete.',
  DE: 'Du bekommst diese E-Mail einmal im Jahr, weil du OpenAthlete nutzt.',
  PL: 'Dostajesz tę wiadomość raz w roku, ponieważ korzystasz z OpenAthlete.',
  NL: 'Je krijgt deze e-mail één keer per jaar omdat je OpenAthlete gebruikt.',
};

/**
 * "Today they cover 34% of the costs.": the Supporters' share, for the
 * other emails that speak of them
 */
export function supportersCoverSentence(
  language: EmailLanguage,
  percent: number,
): string {
  return translations[language].coverage(percent);
}

export interface SupportLetterProps extends LifecycleEmailProps {
  /** Activities of the reader this year; 0 leaves the sentence out */
  activityCount: number;
  /** Share of the running costs the Supporters cover; null: not said */
  coveragePercent: number | null;
  /** The year the letter asks for */
  nextYear: number;
  /** The yearly price, formatted */
  yearPrice: string;
  /** The one-time price, formatted; null while it cannot be paid */
  oncePrice: string | null;
  subscriptionUrl: string;
}

export function buildSupportLetterEmail(
  props: SupportLetterProps,
): LifecycleEmail {
  const { language } = props;
  const t = translations[language];
  const year = [
    ...(props.activityCount > 0
      ? [t.synced(formatNumber(language, props.activityCount))]
      : []),
    t.funded,
    ...(props.coveragePercent !== null
      ? [t.coverage(props.coveragePercent)]
      : []),
  ].join(' ');
  const price = props.oncePrice
    ? t.priceYearOrOnce(props.yearPrice, props.oncePrice)
    : t.priceYear(props.yearPrice);
  return {
    subject: t.subject,
    ...renderEmail({
      language,
      title: t.subject,
      preview: t.intro,
      footer: props.footer,
      variant: 'letter',
      blocks: [
        paragraph(greeting(language, props.name)),
        paragraph(t.intro),
        paragraph(year),
        paragraph(`${t.ask(props.nextYear)} ${price}`),
        button({ href: props.subscriptionUrl, label: t.cta(props.nextYear) }),
        paragraph(t.thanks),
        signature(props.signature),
      ],
    }),
  };
}
