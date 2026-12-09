import { HOME_TEST_VARIANTS } from '@/components/home/hero-variants';
import { HomeContent } from '@/components/home/home-content';
import { initLocale } from '@/i18n/server';
import { notFound } from 'next/navigation';

/**
 * The home page's test variants. The middleware serves them at the home URL
 * to a quarter of the visitors each and redirects their own URLs there, so
 * they have the home page's metadata, canonical included.
 */
// eslint-disable-next-line react-refresh/only-export-components
export { generateMetadata } from '../../../page';

export const dynamicParams = false;

// eslint-disable-next-line react-refresh/only-export-components
export function generateStaticParams() {
  return HOME_TEST_VARIANTS.map((variant) => ({ variant }));
}

type Props = { params: Promise<{ locale: string; variant: string }> };

export default async function HomeTestPage({ params }: Props) {
  const { locale, variant } = await params;
  const test = HOME_TEST_VARIANTS.find((v) => v === variant);
  if (!test) notFound();
  return <HomeContent locale={initLocale(locale)} variant={test} />;
}
