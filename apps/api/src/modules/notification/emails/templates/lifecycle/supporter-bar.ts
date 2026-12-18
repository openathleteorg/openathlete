import type { EmailLanguage } from '@openathlete/shared';

import { Block, note, progress } from '../../core/blocks';
import { formatNumber } from '../../core/format';

/**
 * What the Supporter bar of the recaps says: how far the Supporters are
 * from the goal, or, while they are few, the share of the running costs
 * they cover (a count near zero says the project is fragile; a share says
 * what a new Supporter changes). `url` is the subscription page.
 */
export type SupporterLine =
  | { count: number; goal: number; url: string }
  | { coverage: number; url: string };

const translations = {
  FR: {
    count: (n: string, goal: string) =>
      `OpenAthlete vit sans pub ni investisseur, grâce à ses Supporters : ${n} sur un objectif de ${goal}.`,
    coverage: (pct: string) =>
      `Les Supporters couvrent ${pct}\u00a0% des frais d'OpenAthlete.`,
    link: 'En savoir plus',
  },
  EN: {
    count: (n: string, goal: string) =>
      `OpenAthlete runs without ads or investors, thanks to its Supporters: ${n} out of a goal of ${goal}.`,
    coverage: (pct: string) =>
      `Supporters cover ${pct}% of OpenAthlete's costs.`,
    link: 'Learn more',
  },
  IT: {
    count: (n: string, goal: string) =>
      `OpenAthlete vive senza pubblicità né investitori, grazie ai suoi Supporter: ${n} su un obiettivo di ${goal}.`,
    coverage: (pct: string) =>
      `I Supporter coprono il ${pct}% dei costi di OpenAthlete.`,
    link: 'Scopri di più',
  },
  ES: {
    count: (n: string, goal: string) =>
      `OpenAthlete vive sin publicidad ni inversores, gracias a sus Supporters: ${n} de un objetivo de ${goal}.`,
    coverage: (pct: string) =>
      `Los Supporters cubren el ${pct}\u00a0% de los gastos de OpenAthlete.`,
    link: 'Saber más',
  },
  PT_BR: {
    count: (n: string, goal: string) =>
      `O OpenAthlete vive sem anúncios nem investidores, graças aos seus Supporters: ${n} de uma meta de ${goal}.`,
    coverage: (pct: string) =>
      `Os Supporters cobrem ${pct}% dos custos do OpenAthlete.`,
    link: 'Saiba mais',
  },
  DE: {
    count: (n: string, goal: string) =>
      `OpenAthlete lebt ohne Werbung und ohne Investoren, dank seiner Supporter: ${n} von einem Ziel von ${goal}.`,
    coverage: (pct: string) =>
      `Die Supporter decken ${pct}\u00a0% der Kosten von OpenAthlete.`,
    link: 'Mehr erfahren',
  },
  PL: {
    count: (n: string, goal: string) =>
      `OpenAthlete działa bez reklam i inwestorów, dzięki swoim Supporterom: ${n} przy celu ${goal}.`,
    coverage: (pct: string) =>
      `Supporterzy pokrywają ${pct}% kosztów OpenAthlete.`,
    link: 'Dowiedz się więcej',
  },
  NL: {
    count: (n: string, goal: string) =>
      `OpenAthlete draait zonder advertenties of investeerders, dankzij zijn Supporters: ${n} van een doel van ${goal}.`,
    coverage: (pct: string) =>
      `Supporters dekken ${pct}% van de kosten van OpenAthlete.`,
    link: 'Meer weten',
  },
} satisfies Record<EmailLanguage, unknown>;

/** The bar and its link, at the foot of a recap */
export function supporterBar(
  language: EmailLanguage,
  line: SupporterLine,
): Block[] {
  const t = translations[language];
  return [
    'coverage' in line
      ? progress({
          value: line.coverage,
          goal: 100,
          caption: t.coverage(formatNumber(language, line.coverage)),
        })
      : progress({
          value: line.count,
          goal: line.goal,
          caption: t.count(
            formatNumber(language, line.count),
            formatNumber(language, line.goal),
          ),
        }),
    note({ href: line.url, label: t.link }),
  ];
}
