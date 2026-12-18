import { LegalPage } from '@/components/legal/legal-page';
import { BreadcrumbListStructuredData } from '@/components/seo/structured-data';
import { formatPrice } from '@/content/pricing';
import { initLocale } from '@/i18n/server';
import { supporterPriceVars } from '@/lib/supporter-prices';
import { m } from '@/paraglide/messages';
import {
  DATE_LOCALES,
  type SupportedLocale,
  localePath,
  localizedUrl,
} from '@/utils/locales';
import Link from 'next/link';

import {
  ORGANISATION_BRAND_INCLUDED_FROM,
  ORGANISATION_COMMITMENT_MONTHS,
  ORGANISATION_EXTRAS,
  ORGANISATION_FLEXIBLE_MARKUP,
  ORGANISATION_PILOT,
  ORGANISATION_TIERS,
  TERMS_OF_SALE_VERSION,
} from '@openathlete/shared';

import { generateMetadata as pageMetadata } from '../../metadata';

type Props = { params: Promise<{ locale: string }> };

// Update with the terms version accepted in the app; never the build date
// The version the subscriptions record: one date to change
const LAST_UPDATED = TERMS_OF_SALE_VERSION;

/** The Organisation tiers and terms, from the offers table, in euros */
function organisationVars(locale: SupportedLocale) {
  const intl = DATE_LOCALES[locale];
  const count = new Intl.NumberFormat(intl);
  const euros = (cents: number) => formatPrice(cents / 100, 'EUR', intl);
  const commitment = String(ORGANISATION_COMMITMENT_MONTHS);
  return {
    orgTiers: new Intl.ListFormat(intl, { type: 'disjunction' }).format(
      ORGANISATION_TIERS.map((tier) => count.format(tier.maxAthletes)),
    ),
    orgMax: count.format(ORGANISATION_TIERS.at(-1)?.maxAthletes ?? 0),
    commitment,
    markup: new Intl.NumberFormat(intl, { style: 'percent' }).format(
      ORGANISATION_FLEXIBLE_MARKUP - 1,
    ),
    extras: {
      brandSetup: euros(ORGANISATION_EXTRAS.brandSetup.eur),
      brandMonthly: euros(ORGANISATION_EXTRAS.brandMonthly.eur),
      includedFrom: count.format(ORGANISATION_BRAND_INCLUDED_FROM),
      customFrom: euros(ORGANISATION_EXTRAS.customWorkFrom.eur),
      pilotDays: String(ORGANISATION_PILOT.days),
      pilotCoaches: String(ORGANISATION_PILOT.coaches),
    },
    tiers: ORGANISATION_TIERS.map(({ maxAthletes, prices }) => ({
      athletes: count.format(maxAthletes),
      month: euros(prices.eur.monthly),
      year: euros(prices.eur.yearly),
      flexible: euros(prices.eur.flexible),
      commitment,
    })),
  };
}

// eslint-disable-next-line react-refresh/only-export-components
export async function generateMetadata({ params }: Props) {
  const locale = initLocale((await params).locale);
  const prices = supporterPriceVars(locale);
  return pageMetadata({
    locale,
    path: '/terms-of-sale',
    title: `${m.terms_title()} | OpenAthlete`,
    description: m.terms_seo_description(prices),
  });
}

export default async function TermsOfSalePage({ params }: Props) {
  const locale = initLocale((await params).locale);
  const prices = supporterPriceVars(locale);
  const organisation = organisationVars(locale);

  return (
    <>
      <BreadcrumbListStructuredData
        items={[
          { name: m.blog_home(), url: localizedUrl(locale) },
          {
            name: m.terms_title(),
            url: localizedUrl(locale, '/terms-of-sale'),
          },
        ]}
      />
      <LegalPage
        locale={locale}
        path="/terms-of-sale"
        title={m.terms_title()}
        updated={LAST_UPDATED}
        intro={<p>{m.terms_intro()}</p>}
        sections={[
          {
            id: 'seller',
            title: m.terms_seller_title(),
            body: <p>{m.terms_seller_content()}</p>,
          },
          {
            id: 'offer',
            title: m.terms_offer_title(),
            body: (
              <>
                <p>{m.terms_offer_content()}</p>
                <ul>
                  <li>{m.terms_offer_list_2()}</li>
                  <li>{m.terms_offer_list_3()}</li>
                  <li>{m.terms_offer_list_5()}</li>
                  <li>{m.terms_offer_list_6()}</li>
                </ul>
                <p>{m.terms_offer_note()}</p>
                <p>{m.terms_offer_coach(prices)}</p>
                <p>{m.terms_offer_trial(prices)}</p>
                <p>{m.terms_offer_earlier()}</p>
                <p>{m.terms_offer_clubs(prices)}</p>
                <p>{m.terms_offer_club_plan(prices)}</p>
                <p>{m.terms_offer_organisation(organisation)}</p>
              </>
            ),
          },
          {
            id: 'price',
            title: m.terms_price_title(),
            body: (
              <>
                <p>{m.terms_price_content(prices)}</p>
                <p>{m.terms_price_once(prices)}</p>
                <p>{m.terms_price_coach(prices)}</p>
                <p>{m.terms_price_founders()}</p>
                <p>{m.terms_price_organisation()}</p>
                <ul>
                  {organisation.tiers.map((tier) => (
                    <li key={tier.athletes}>
                      {m.terms_price_organisation_tier(tier)}
                    </li>
                  ))}
                </ul>
                <p>{m.terms_price_organisation_extras(organisation.extras)}</p>
                <p>{m.terms_price_organisation_vat()}</p>
              </>
            ),
          },
          {
            id: 'order',
            title: m.terms_order_title(),
            body: (
              <>
                <p>{m.terms_order_content()}</p>
                <p>{m.terms_order_google_play()}</p>
                <p>{m.terms_order_organisation()}</p>
              </>
            ),
          },
          {
            id: 'duration',
            title: m.terms_duration_title(),
            body: (
              <>
                <p>{m.terms_duration_content()}</p>
                <p>{m.terms_duration_organisation(organisation)}</p>
              </>
            ),
          },
          {
            // Same anchor as the previous page, which links may point to
            id: 'withdrawal',
            title: m.terms_withdrawal_title(),
            body: (
              <>
                <p>{m.terms_withdrawal_content()}</p>
                <p>{m.terms_withdrawal_how()}</p>
                <blockquote>{m.terms_withdrawal_form()}</blockquote>
                <p>{m.terms_withdrawal_organisation()}</p>
              </>
            ),
          },
          {
            id: 'warranty',
            title: m.terms_warranty_title(),
            body: <p>{m.terms_warranty_content()}</p>,
          },
          {
            id: 'data',
            title: m.terms_data_title(),
            body: (
              <>
                <p>
                  {m.terms_data_content()}{' '}
                  <Link href={localePath(locale, '/privacy-policy')}>
                    {m.privacy_policy_title()}
                  </Link>
                </p>
                <p>{m.terms_data_organisation()}</p>
                <ul>
                  <li>{m.terms_data_organisation_list_1()}</li>
                  <li>{m.terms_data_organisation_list_2()}</li>
                  <li>{m.terms_data_organisation_list_3()}</li>
                  <li>{m.terms_data_organisation_list_4()}</li>
                  <li>{m.terms_data_organisation_list_5()}</li>
                  <li>{m.terms_data_organisation_list_6()}</li>
                </ul>
                <p>{m.terms_data_organisation_end()}</p>
              </>
            ),
          },
          {
            id: 'disputes',
            title: m.terms_disputes_title(),
            body: <p>{m.terms_disputes_content()}</p>,
          },
          {
            id: 'law',
            title: m.terms_law_title(),
            body: <p>{m.terms_law_content()}</p>,
          },
        ]}
      />
    </>
  );
}
