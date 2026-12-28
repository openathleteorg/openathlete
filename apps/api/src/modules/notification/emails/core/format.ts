import type { EmailLanguage } from '@openathlete/shared';

const locales: Record<EmailLanguage, string> = {
  FR: 'fr-FR',
  EN: 'en-GB',
  IT: 'it-IT',
  ES: 'es-ES',
  PT_BR: 'pt-BR',
  DE: 'de-DE',
  PL: 'pl-PL',
  NL: 'nl-NL',
};

export function formatNumber(
  language: EmailLanguage,
  value: number,
  maximumFractionDigits = 0,
) {
  return new Intl.NumberFormat(locales[language], {
    maximumFractionDigits,
  }).format(value);
}

/** A price in euros from cents, without decimals when there are none: 50 € */
export function formatEuros(language: EmailLanguage, cents: number) {
  return formatPrice(language, cents, 'EUR');
}

/** A price from cents in a currency (EUR, USD), decimals only when needed */
export function formatPrice(
  language: EmailLanguage,
  cents: number,
  currency: string,
) {
  return new Intl.NumberFormat(locales[language], {
    style: 'currency',
    currency: currency.toUpperCase(),
    minimumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);
}

/** Meters as kilometers: one decimal under 100 km, none above */
export function formatKm(language: EmailLanguage, meters: number) {
  const km = meters / 1000;
  return `${formatNumber(language, km, km < 100 ? 1 : 0)} km`;
}

export function formatDuration(language: EmailLanguage, seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.round((seconds % 3600) / 60);
  const mm = String(minutes).padStart(2, '0');
  if (language === 'EN') return hours ? `${hours}h ${mm}m` : `${minutes}m`;
  return hours ? `${hours} h ${mm}` : `${minutes} min`;
}

/** 4 November */
export function formatDay(language: EmailLanguage, date: Date) {
  return new Intl.DateTimeFormat(locales[language], {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(date);
}

/** 4 November 2027: for a day far enough for its year to matter */
export function formatFullDay(language: EmailLanguage, date: Date) {
  return new Intl.DateTimeFormat(locales[language], {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

/** Short weekday and day of a local date (YYYY-MM-DD): "lun. 24" */
export function formatWeekday(language: EmailLanguage, date: string) {
  return new Intl.DateTimeFormat(locales[language], {
    weekday: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00Z`));
}

/** March 2025 */
export function formatMonthYear(language: EmailLanguage, date: Date) {
  return new Intl.DateTimeFormat(locales[language], {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

/** The month's name as the language writes it inside a sentence */
export function monthName(language: EmailLanguage, month: string) {
  return new Intl.DateTimeFormat(locales[language], {
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${month}-01T00:00:00Z`));
}

export function capitalize(text: string) {
  return text.charAt(0).toLocaleUpperCase() + text.slice(1);
}

const providerNames: Record<string, string> = {
  STRAVA: 'Strava',
  GARMIN: 'Garmin',
  POLAR: 'Polar',
  SUUNTO: 'Suunto',
  COROS: 'COROS',
  CONCEPT2: 'Concept2',
};

export function providerName(provider: string) {
  return providerNames[provider] ?? provider;
}

/**
 * Polish nouns take three forms after a number: 1 trening, 2 treningi,
 * 5 treningów (and 12-14 like 5). `count` may be already formatted.
 */
export function polishPlural(
  count: number | string,
  one: string,
  few: string,
  many: string,
) {
  const n =
    typeof count === 'number' ? count : Number(count.replace(/\D/g, ''));
  if (n === 1) return one;
  const tens = n % 100;
  const units = n % 10;
  return units >= 2 && units <= 4 && (tens < 12 || tens > 14) ? few : many;
}

/** Whole euros, or a range of them: €50–€100, 50 €–100 € */
export function formatEuroRange(
  language: EmailLanguage,
  min: number,
  max?: number,
) {
  const format = new Intl.NumberFormat(locales[language], {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
  });
  return max === undefined
    ? format.format(min)
    : `${format.format(min)}–${format.format(max)}`;
}

/** A language's name in the email's language, from its code: Portuguese */
export function formatLanguageName(language: EmailLanguage, code: string) {
  const name = new Intl.DisplayNames(locales[language], {
    type: 'language',
  }).of(code);
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : code;
}
