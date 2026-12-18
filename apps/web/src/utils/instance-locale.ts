import { isLocale } from '@/paraglide/runtime';

/** Read before rendering; Docker injects this without changing hashed bundles. */
export function instanceDefaultLocale(doc: Pick<Document, 'querySelector'>) {
  const locale = doc.querySelector<HTMLMetaElement>(
    'meta[name="openathlete-default-locale"]',
  )?.content;
  return isLocale(locale) ? locale : undefined;
}
