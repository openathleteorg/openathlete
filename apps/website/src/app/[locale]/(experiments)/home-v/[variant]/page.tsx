import { HomeContent } from '@/components/home/home-content';
import { initLocale } from '@/i18n/server';

/**
 * The home page's test variant. The middleware serves it at the home URL to
 * half the visitors and redirects its own URL there, so it has the home
 * page's metadata, canonical included.
 */
// eslint-disable-next-line react-refresh/only-export-components
export { generateMetadata } from '../../page';

type Props = { params: Promise<{ locale: string }> };

export default async function HomeTestPage({ params }: Props) {
  const locale = initLocale((await params).locale);
  return <HomeContent locale={locale} variant="test" />;
}
