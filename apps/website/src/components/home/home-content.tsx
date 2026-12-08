import { homeFaqEntries } from '@/components/home/faq-entries';
import { HomeHero } from '@/components/home/hero';
import type { HomeHeroVariant } from '@/components/home/hero-experiment';
import {
  HomeAi,
  HomeCost,
  HomeFaq,
  HomeLoad,
  HomeLogos,
  HomeMobile,
  HomeOpenSource,
  HomePaths,
  HomePricing,
  HomeTour,
} from '@/components/home/sections';
import {
  FAQPageStructuredData,
  SoftwareApplicationStructuredData,
} from '@/components/seo/structured-data';
import { CtaBand } from '@/components/site/cta-band';
import { m } from '@/paraglide/messages';
import type { SupportedLocale } from '@/utils/locales';

/** The home page, in the hero variant the middleware picked. */
export function HomeContent({
  locale,
  variant,
}: {
  locale: SupportedLocale;
  variant: HomeHeroVariant;
}) {
  return (
    <>
      <SoftwareApplicationStructuredData
        locale={locale}
        description={m.home_seo_description()}
      />
      <FAQPageStructuredData faqs={homeFaqEntries(locale)} />
      <HomeHero locale={locale} variant={variant} />
      <HomeLogos />
      <HomePaths locale={locale} />
      <HomeTour locale={locale} />
      <HomeLoad locale={locale} />
      <HomeAi locale={locale} />
      <HomeCost />
      <HomeOpenSource locale={locale} />
      <HomePricing />
      <HomeMobile locale={locale} />
      <HomeFaq locale={locale} />
      <CtaBand
        locale={locale}
        placement="home_final"
        title={m.home_final_title()}
        body={m.home_final_body()}
      />
    </>
  );
}
