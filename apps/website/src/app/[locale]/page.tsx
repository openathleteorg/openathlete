import { HomeContent } from '@/components/home/home-content';
import { initLocale } from '@/i18n/server';
import { m } from '@/paraglide/messages';

import { generateMetadata as pageMetadata } from '../metadata';

type Props = { params: Promise<{ locale: string }> };

// eslint-disable-next-line react-refresh/only-export-components
export async function generateMetadata({ params }: Props) {
  const locale = initLocale((await params).locale);
  return pageMetadata({
    locale,
    title: m.home_seo_title(),
    description: m.home_seo_description(),
    // Drawn by marketing/studio (screens of the app), not by the /og route
    image: `/social/home-${locale}.jpg`,
  });
}

export default async function HomePage({ params }: Props) {
  const locale = initLocale((await params).locale);
  return <HomeContent locale={locale} variant="control" />;
}
