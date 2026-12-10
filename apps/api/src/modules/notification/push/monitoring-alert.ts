import { Language } from 'src/common/constants/languages.constant';

import { metricLabel } from '../metric-labels';
import type { PushNotificationTranslation } from './translations';

type Copy = {
  /** "HRV below their norm for 3 days" */
  below: (metric: string, days: number) => string;
  above: (metric: string, days: number) => string;
  /** "(52 ms, norm 58–66)" */
  detail: (value: string, low: string, high: string) => string;
  /** One day: "since today" reads better than "for 1 day" */
  today: (metric: string, below: boolean) => string;
};

const translations: Record<Language, Copy> = {
  [Language.FR]: {
    below: (metric, days) => `${metric} sous sa norme depuis ${days} jours`,
    above: (metric, days) =>
      `${metric} au-dessus de sa norme depuis ${days} jours`,
    today: (metric, below) =>
      `${metric} ${below ? 'sous' : 'au-dessus de'} sa norme aujourd'hui`,
    detail: (value, low, high) => `(${value}, norme ${low}–${high})`,
  },
  [Language.EN]: {
    below: (metric, days) => `${metric} below their norm for ${days} days`,
    above: (metric, days) => `${metric} above their norm for ${days} days`,
    today: (metric, below) =>
      `${metric} ${below ? 'below' : 'above'} their norm today`,
    detail: (value, low, high) => `(${value}, norm ${low}–${high})`,
  },
  [Language.IT]: {
    below: (metric, days) => `${metric} sotto la sua norma da ${days} giorni`,
    above: (metric, days) => `${metric} sopra la sua norma da ${days} giorni`,
    today: (metric, below) =>
      `${metric} ${below ? 'sotto' : 'sopra'} la sua norma oggi`,
    detail: (value, low, high) => `(${value}, norma ${low}–${high})`,
  },
  [Language.ES]: {
    below: (metric, days) =>
      `${metric} por debajo de su norma desde hace ${days} días`,
    above: (metric, days) =>
      `${metric} por encima de su norma desde hace ${days} días`,
    today: (metric, below) =>
      `${metric} ${below ? 'por debajo' : 'por encima'} de su norma hoy`,
    detail: (value, low, high) => `(${value}, norma ${low}–${high})`,
  },
  [Language.PT_BR]: {
    below: (metric, days) => `${metric} abaixo da norma há ${days} dias`,
    above: (metric, days) => `${metric} acima da norma há ${days} dias`,
    today: (metric, below) =>
      `${metric} ${below ? 'abaixo' : 'acima'} da norma hoje`,
    detail: (value, low, high) => `(${value}, norma ${low}–${high})`,
  },
  [Language.DE]: {
    below: (metric, days) => `${metric} seit ${days} Tagen unter der Norm`,
    above: (metric, days) => `${metric} seit ${days} Tagen über der Norm`,
    today: (metric, below) =>
      `${metric} heute ${below ? 'unter' : 'über'} der Norm`,
    detail: (value, low, high) => `(${value}, Norm ${low}–${high})`,
  },
  [Language.PL]: {
    below: (metric, days) => `${metric} poniżej normy od ${days} dni`,
    above: (metric, days) => `${metric} powyżej normy od ${days} dni`,
    today: (metric, below) =>
      `${metric} dziś ${below ? 'poniżej' : 'powyżej'} normy`,
    detail: (value, low, high) => `(${value}, norma ${low}–${high})`,
  },
  [Language.NL]: {
    below: (metric, days) => `${metric} al ${days} dagen onder de norm`,
    above: (metric, days) => `${metric} al ${days} dagen boven de norm`,
    today: (metric, below) =>
      `${metric} vandaag ${below ? 'onder' : 'boven'} de norm`,
    detail: (value, low, high) => `(${value}, norm ${low}–${high})`,
  },
};

const DAY_MS = 24 * 3600 * 1000;

/** Hours for sleep, a figure with its unit otherwise */
function format(value: number, unit: string, decimals: number): string {
  if (unit === 'h') {
    const minutes = Math.round(value * 60);
    return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
  }
  const factor = 10 ** decimals;
  const shown = String(Math.round(value * factor) / factor);
  return unit && !unit.startsWith('/') ? `${shown} ${unit}` : shown;
}

/**
 * A coach's notice that an athlete's metric left their norm:
 * "Léa: HRV below their norm for 3 days (52 ms, norm 58–66)".
 */
export function monitoringAlertNotification(
  language: Language,
  athleteName: string,
  signal: {
    metricKey: string;
    /** A custom measurement's name */
    label?: string;
    current: number;
    low: number | null;
    high: number | null;
    unit: string;
    decimals: number;
    since: string;
    today: string;
  },
): PushNotificationTranslation {
  const copy = translations[language] ?? translations[Language.EN];
  const metric = signal.label ?? metricLabel(language, signal.metricKey);
  const center =
    signal.low !== null && signal.high !== null
      ? (signal.low + signal.high) / 2
      : null;
  const below = center === null || signal.current < center;
  const days =
    Math.round(
      (Date.parse(`${signal.today}T00:00:00Z`) -
        Date.parse(`${signal.since}T00:00:00Z`)) /
        DAY_MS,
    ) + 1;
  const headline =
    days <= 1
      ? copy.today(metric, below)
      : below
        ? copy.below(metric, days)
        : copy.above(metric, days);
  const value = format(signal.current, signal.unit, signal.decimals);
  const detail =
    signal.low !== null && signal.high !== null
      ? ` ${copy.detail(
          value,
          format(signal.low, signal.unit === 'h' ? 'h' : '', signal.decimals),
          format(signal.high, signal.unit, signal.decimals),
        )}`
      : ` (${value})`;
  return { title: athleteName, body: `${headline}${detail}` };
}
