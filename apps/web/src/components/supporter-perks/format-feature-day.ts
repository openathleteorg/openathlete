import { getLocale } from '@/paraglide/runtime';

/** "20 Dec": the day an early access ends, in the app's language */
export function formatFeatureDay(day: string): string {
  return new Intl.DateTimeFormat(getLocale(), {
    day: 'numeric',
    // Written in full: "13 janv." would double the full stop of a sentence
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));
}
