import { ArrowLink } from '@/components/features/kit';
import {
  BreadcrumbListStructuredData,
  FAQPageStructuredData,
  WebPageStructuredData,
} from '@/components/seo/structured-data';
import { CostCalculator } from '@/components/site/cost-calculator';
import { CtaBand } from '@/components/site/cta-band';
import { Faq } from '@/components/site/faq';
import {
  Container,
  Section,
  SectionHeading,
} from '@/components/site/layout-primitives';
import {
  COACH_PRICING,
  PRICES_CHECKED_ON,
  formatPrice,
  openAthleteYearly,
} from '@/content/pricing';
import { initLocale } from '@/i18n/server';
import { supporterPriceVars } from '@/lib/supporter-prices';
import { m } from '@/paraglide/messages';
import {
  DATE_LOCALES,
  formatLongDate,
  localePath,
  localizedUrl,
} from '@/utils/locales';

import { generateMetadata as pageMetadata } from '../../../metadata';
import { faqEntries } from '../../pricing/page-kit';

type Props = { params: Promise<{ locale: string }> };

const PATH = '/compare/coach-pricing';
/** Roster sizes of the table: around each vendor's price steps */
const ROSTERS = [5, 10, 15, 25, 50, 100];

// eslint-disable-next-line react-refresh/only-export-components
export async function generateMetadata({ params }: Props) {
  const locale = initLocale((await params).locale);
  return pageMetadata({
    locale,
    path: PATH,
    title: m.coachprice_seo_title(),
    description: m.coachprice_seo_description(supporterPriceVars(locale)),
  });
}

/** What a coach pays per year on each platform, by number of athletes. */
export default async function CoachPricingPage({ params }: Props) {
  const locale = initLocale((await params).locale);
  const prices = supporterPriceVars(locale);
  const intl = DATE_LOCALES[locale];
  const faqs = faqEntries('coachprice_faq', 3, prices);
  const columns = [
    {
      id: 'openathlete',
      name: 'OpenAthlete',
      price: (athletes: number) =>
        formatPrice(openAthleteYearly(athletes), 'EUR', intl),
    },
    ...COACH_PRICING.map((vendor) => ({
      id: vendor.id,
      name: vendor.name,
      price: (athletes: number) =>
        formatPrice(vendor.yearly(athletes), vendor.currency, intl),
    })),
  ];

  return (
    <>
      <WebPageStructuredData
        locale={locale}
        title={m.coachprice_seo_title()}
        description={m.coachprice_seo_description(prices)}
        url={localizedUrl(locale, PATH)}
      />
      <BreadcrumbListStructuredData
        items={[
          { name: 'OpenAthlete', url: localizedUrl(locale) },
          {
            name: m.site_nav_compare(),
            url: localizedUrl(locale, '/compare'),
          },
          { name: m.coachprice_h1(), url: localizedUrl(locale, PATH) },
        ]}
      />
      <FAQPageStructuredData faqs={faqs} />

      <Section>
        <Container>
          <SectionHeading
            as="h1"
            kicker={m.site_nav_compare()}
            title={m.coachprice_h1()}
            lead={m.coachprice_lead(prices)}
          />

          <div className="mt-12 overflow-x-auto rounded-3xl border border-border">
            <table className="w-full min-w-[44rem] text-left text-[0.95rem] tabular-nums">
              <caption className="sr-only">{m.coachprice_h1()}</caption>
              <thead className="bg-paper">
                <tr>
                  <th scope="col" className="px-5 py-4 font-semibold">
                    {m.cost_athletes_label()}
                  </th>
                  {columns.map((column) => (
                    <th
                      key={column.id}
                      scope="col"
                      className="px-5 py-4 font-semibold"
                    >
                      {column.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ROSTERS.map((athletes) => (
                  <tr key={athletes} className="border-t border-border">
                    <th scope="row" className="px-5 py-3.5 font-medium">
                      {athletes}
                    </th>
                    {columns.map((column, index) => (
                      <td
                        key={column.id}
                        className={
                          index === 0
                            ? 'px-5 py-3.5 font-semibold text-mint-strong'
                            : 'px-5 py-3.5'
                        }
                      >
                        {column.price(athletes)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-4 max-w-3xl text-[0.82rem] leading-relaxed text-muted-foreground">
            {m.coachprice_table_note()}{' '}
            {m.cost_footnote({
              date: formatLongDate(PRICES_CHECKED_ON, locale),
            })}{' '}
            {m.cost_sources()}:{' '}
            {COACH_PRICING.map((vendor, index) => (
              <span key={vendor.id}>
                <a
                  href={vendor.source}
                  target="_blank"
                  rel="noopener nofollow"
                  className="underline underline-offset-2 hover:no-underline"
                >
                  {vendor.name}
                </a>
                {index < COACH_PRICING.length - 1 ? ', ' : '.'}
              </span>
            ))}
          </p>
        </Container>
      </Section>

      <Section tone="paper">
        <Container>
          <div className="grid items-start gap-12 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <h2 className="display-2-side">{m.coachprice_read_title()}</h2>
              <div className="mt-6 space-y-4 leading-relaxed text-muted-foreground">
                <p>{m.coachprice_read_1()}</p>
                <p>{m.coachprice_read_2(prices)}</p>
                <p>{m.coachprice_read_3()}</p>
              </div>
              <div className="mt-7 flex flex-col items-start gap-3">
                <ArrowLink href={localePath(locale, '/coaches')}>
                  {m.coach_line_link()}
                </ArrowLink>
                <ArrowLink href={localePath(locale, '/organisations')}>
                  {m.site_nav_organisations()}
                </ArrowLink>
                <ArrowLink href={localePath(locale, '/compare')}>
                  {m.compare_hub_h1()}
                </ArrowLink>
              </div>
            </div>
            <div className="lg:col-span-7">
              <CostCalculator placement="coach_pricing" />
            </div>
          </div>
        </Container>
      </Section>

      <Section>
        <Container size="narrow">
          <h2 className="display-3 mb-8">{m.tools_common_faq_title()}</h2>
          <Faq items={faqs} placement="coach_pricing" />
        </Container>
      </Section>

      <CtaBand
        locale={locale}
        placement="coach_pricing_final"
        title={m.coachespage_final_title()}
        body={m.coachespage_final_body(prices)}
      />
    </>
  );
}
