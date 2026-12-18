import { getLocale } from '@/paraglide/runtime';

/**
 * Numbers as the rider reads them: in their locale (32,4 in French), with a
 * fixed number of decimals so the HUD's digits never jump.
 */
const formatters = new Map<string, Intl.NumberFormat>();

function decimal(value: number, digits: number): string {
  const key = `${getLocale()}:${digits}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(getLocale(), {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    formatters.set(key, formatter);
  }
  return formatter.format(value);
}

/** 4:05, 1:02:09: a chronometer */
export const formatClock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
};

/** 45 min, 1 h 05: a planned length */
export const formatDuration = (seconds: number) => {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
};

export const formatKm = (meters: number, digits = 1) =>
  decimal(meters / 1000, digits);
export const formatKmh = (ms: number) => decimal(ms * 3.6, 1);
/** Signed: a descent reads −3,2 %, never −0,0 % */
export const formatGrade = (grade: number) => {
  const percent = Math.round(grade * 1000) / 10;
  return `${decimal(Math.abs(percent), 1)} %`;
};
