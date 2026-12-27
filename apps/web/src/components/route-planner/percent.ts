import { getLocale } from '@/paraglide/runtime';

/** 4.25 as 4.3 %, with as many digits as asked for */
export const percent = (value: number, digits = 0) =>
  new Intl.NumberFormat(getLocale(), {
    style: 'percent',
    maximumFractionDigits: digits,
  }).format(value / 100);
