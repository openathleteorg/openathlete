import { getLocale } from '@/paraglide/runtime';

/*
 * Numbers in the athlete's language: "42.2" or "42,2", "8.0%" or "8,0 %".
 * Grouping uses a plain no-break space: the narrow one some locales use
 * vanishes at display sizes.
 */

const plainSpaces = (text: string) => text.replace(/\u202f/g, '\u00a0');

const formats = new Map<string, Intl.NumberFormat>();

/** Formatters are slow to create: one per language and set of options */
function numberFormat(options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const locale = getLocale();
  const key = `${locale} ${JSON.stringify(options)}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, options);
    formats.set(key, format);
  }
  return format;
}

/** What rounds to zero is zero: no "-0" */
const noMinusZero = (value: number, decimals: number) =>
  Number(value.toFixed(decimals)) === 0 ? 0 : value;

export function formatNumber(value: number, decimals = 0): string {
  return plainSpaces(
    numberFormat({
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(noMinusZero(value, decimals)),
  );
}

/** A balance, its sign written out: "+18", "-4", and a bare "0" */
export function formatSigned(value: number): string {
  return numberFormat({
    maximumFractionDigits: 0,
    signDisplay: 'exceptZero',
  }).format(noMinusZero(value, 0));
}

/** The tick of an axis: decimals only where there are some, no grouping */
export function formatTick(value: number, decimals = 1): string {
  return numberFormat({
    maximumFractionDigits: decimals,
    useGrouping: false,
  }).format(noMinusZero(value, decimals));
}

/**
 * A share, 1 being the whole: "45 %" or "45%". `signed` writes the plus of a
 * change.
 */
export function formatPercent(
  share: number,
  { decimals = 0, signed = false } = {},
): string {
  return plainSpaces(
    numberFormat({
      style: 'percent',
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
      signDisplay: signed ? 'exceptZero' : 'auto',
    }).format(noMinusZero(share, decimals + 2)),
  );
}
