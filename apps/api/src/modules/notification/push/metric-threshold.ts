import { Language } from 'src/common/constants/languages.constant';

import { metricLabel } from '../metric-labels';
import type { PushNotificationTranslation } from './translations';

type Copy = {
  title: (athlete: string) => string;
  /** "Resting HR 62, above 58" */
  above: (metric: string, value: string, bound: string) => string;
  below: (metric: string, value: string, bound: string) => string;
};

const translations: Record<Language, Copy> = {
  [Language.FR]: {
    title: (athlete) => `${athlete} : métrique à surveiller`,
    above: (metric, value, bound) =>
      `${metric} ${value}, au-dessus de ${bound}`,
    below: (metric, value, bound) =>
      `${metric} ${value}, en dessous de ${bound}`,
  },
  [Language.EN]: {
    title: (athlete) => `${athlete}: a metric to look at`,
    above: (metric, value, bound) => `${metric} ${value}, above ${bound}`,
    below: (metric, value, bound) => `${metric} ${value}, below ${bound}`,
  },
  [Language.IT]: {
    title: (athlete) => `${athlete}: una metrica da controllare`,
    above: (metric, value, bound) => `${metric} ${value}, sopra ${bound}`,
    below: (metric, value, bound) => `${metric} ${value}, sotto ${bound}`,
  },
  [Language.ES]: {
    title: (athlete) => `${athlete}: una métrica que revisar`,
    above: (metric, value, bound) =>
      `${metric} ${value}, por encima de ${bound}`,
    below: (metric, value, bound) =>
      `${metric} ${value}, por debajo de ${bound}`,
  },
  [Language.PT_BR]: {
    title: (athlete) => `${athlete}: uma métrica para olhar`,
    above: (metric, value, bound) => `${metric} ${value}, acima de ${bound}`,
    below: (metric, value, bound) => `${metric} ${value}, abaixo de ${bound}`,
  },
  [Language.DE]: {
    title: (athlete) => `${athlete}: ein Wert zum Ansehen`,
    above: (metric, value, bound) => `${metric} ${value}, über ${bound}`,
    below: (metric, value, bound) => `${metric} ${value}, unter ${bound}`,
  },
  [Language.PL]: {
    title: (athlete) => `${athlete}: wskaźnik do sprawdzenia`,
    above: (metric, value, bound) => `${metric} ${value}, powyżej ${bound}`,
    below: (metric, value, bound) => `${metric} ${value}, poniżej ${bound}`,
  },
  [Language.NL]: {
    title: (athlete) => `${athlete}: een waarde om naar te kijken`,
    above: (metric, value, bound) => `${metric} ${value}, boven ${bound}`,
    below: (metric, value, bound) => `${metric} ${value}, onder ${bound}`,
  },
};

const round = (value: number) =>
  String(Math.round(value * 10) / 10).replace(/\.0$/, '');

/** A coach's notice that an athlete's metric went past their bounds. */
export function metricThresholdNotification(
  language: Language,
  athleteName: string,
  metricType: string,
  value: number,
  bounds: { min: number | null; max: number | null },
): PushNotificationTranslation {
  const copy = translations[language] ?? translations[Language.EN];
  const metric = metricLabel(language, metricType);
  const above = bounds.max !== null && value > bounds.max;
  return {
    title: copy.title(athleteName),
    body: above
      ? copy.above(metric, round(value), round(bounds.max!))
      : copy.below(metric, round(value), round(bounds.min ?? value)),
  };
}
