import { msg } from '@/components/compare/text';
import { Breadcrumbs } from '@/components/connect/parts';
import {
  BreadcrumbListStructuredData,
  FAQPageStructuredData,
  WebPageStructuredData,
} from '@/components/seo/structured-data';
import { buttonStyles } from '@/components/site/button';
import { CtaBand } from '@/components/site/cta-band';
import { Faq } from '@/components/site/faq';
import {
  Container,
  Section,
  SectionHeading,
} from '@/components/site/layout-primitives';
import { MigrationHelp } from '@/components/site/migration-help';
import { Reveal, RevealGroup, RevealItem } from '@/components/site/reveal';
import { TrackedLink } from '@/components/site/tracked-link';
import {
  SWITCH_SOURCES,
  type SwitchSource,
  findSwitchSource,
  importGuideUrl,
} from '@/content/switch';
import { initLocale } from '@/i18n/server';
import { signupUrl } from '@/lib/links';
import { m } from '@/paraglide/messages';
import {
  type SupportedLocale,
  localePath,
  localizedUrl,
} from '@/utils/locales';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  Clock,
  Eye,
  Info,
  Repeat,
  Undo2,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { generateMetadata as pageMetadata } from '../../../metadata';

type Props = { params: Promise<{ locale: string; source: string }> };

/** The import page of the app, where a new account lands. */
const MIGRATION_PATH = '/dashboard/migration';

function range(count: number) {
  return Array.from({ length: count }, (_, index) => index + 1);
}

/* eslint-disable react-refresh/only-export-components */
// The locale layout generates each language; this adds the sources
export function generateStaticParams() {
  return SWITCH_SOURCES.map(({ slug }) => ({ source: slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: Props) {
  const { locale: raw, source: slug } = await params;
  const locale = initLocale(raw);
  const source = findSwitchSource(slug);
  if (!source) notFound();
  return pageMetadata({
    locale,
    path: `/switch/${source.slug}`,
    title: msg(`switch_${source.prefix}_seo_title`),
    description: msg(`switch_${source.prefix}_seo_description`),
  });
}
/* eslint-enable react-refresh/only-export-components */

export default async function SwitchPage({ params }: Props) {
  const { locale: raw, source: slug } = await params;
  const locale = initLocale(raw);
  const source = findSwitchSource(slug);
  if (!source) notFound();

  const name = source.name;
  const vars = { name };
  const t = (key: string) => msg(`switch_${source.prefix}_${key}`, vars);
  const path = `/switch/${source.slug}`;
  const placement = `switch_${source.prefix}`;
  const guide = importGuideUrl(source);
  const faqs = range(source.faqs).map((index) => ({
    question: t(`faq_${index}_q`),
    answer: t(`faq_${index}_a`),
  }));

  const safety = [
    { icon: <Eye />, key: 'preview' },
    { icon: <Undo2 />, key: 'undo' },
    { icon: <Repeat />, key: 'twice' },
    { icon: <Clock />, key: 'review' },
  ];

  return (
    <>
      <WebPageStructuredData
        locale={locale}
        title={t('seo_title')}
        description={t('seo_description')}
        url={localizedUrl(locale, path)}
      />
      <BreadcrumbListStructuredData
        items={[
          { name: m.connect_crumb_home(), url: localizedUrl(locale) },
          { name: t('h1'), url: localizedUrl(locale, path) },
        ]}
      />
      <FAQPageStructuredData faqs={faqs} />

      {/* Hero */}
      <section className="relative -mt-[var(--header-height)] overflow-hidden pt-[calc(var(--header-height)+2.5rem)] pb-16 sm:pt-[calc(var(--header-height)+4rem)] sm:pb-24">
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <div className="dot-grid absolute inset-0 [mask-image:radial-gradient(ellipse_70%_60%_at_30%_0%,black,transparent)]" />
          <div className="absolute top-[-10rem] left-[10%] h-[30rem] w-[44rem] rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--sky)_28%,transparent),transparent)] blur-2xl" />
          <div className="absolute top-[6rem] right-[-6rem] h-[26rem] w-[26rem] rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--mint)_20%,transparent),transparent)] blur-2xl" />
        </div>
        <Container className="relative">
          <Breadcrumbs
            items={[
              { name: m.connect_crumb_home(), href: localePath(locale, '/') },
              { name: m.switch_kicker() },
              { name },
            ]}
          />
          <div className="mt-10 grid gap-12 lg:grid-cols-12 lg:gap-16">
            <div className="lg:col-span-7">
              <p className="kicker text-sky-strong">{m.switch_kicker()}</p>
              {/* No entrance animation: the headline is the largest paint */}
              <h1 className="display-1 mt-4">{t('h1')}</h1>
              <div className="mt-7 grid max-w-2xl gap-4 text-[1.06rem] leading-relaxed text-muted-foreground">
                <p>{t('intro_1')}</p>
                <p>{t('intro_2')}</p>
              </div>
              <div className="mt-9 flex flex-col gap-3 sm:flex-row">
                <TrackedLink
                  href={signupUrl(`${placement}_hero`, MIGRATION_PATH)}
                  event="cta_clicked"
                  properties={{ placement: `${placement}_hero`, cta: 'signup' }}
                  className={buttonStyles({
                    size: 'lg',
                    className: 'w-full sm:w-auto',
                  })}
                >
                  {m.switch_cta_start()}
                  <ArrowRight className="transition-transform group-hover/btn:translate-x-0.5" />
                </TrackedLink>
                <a
                  href={guide}
                  className={buttonStyles({
                    variant: 'secondary',
                    size: 'lg',
                    className: 'w-full sm:w-auto',
                  })}
                >
                  <BookOpen />
                  {m.switch_cta_docs()}
                </a>
              </div>
              <p className="mt-5 flex items-center gap-1.5 text-[0.85rem] text-muted-foreground">
                <Check className="size-4 text-mint-strong" />
                {m.switch_free()}
              </p>
              <MigrationHelp placement={placement} className="mt-8" />
            </div>
            <Reveal delay={0.1} className="lg:col-span-5 lg:pt-10">
              <div className="rounded-3xl border border-border bg-white/80 p-6 backdrop-blur sm:p-7">
                <p className="kicker text-muted-foreground">
                  {m.switch_comes_title()}
                </p>
                <ul className="mt-5 grid gap-4">
                  {range(source.comes).map((index) => (
                    <li key={index} className="flex gap-3">
                      <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-mint/20 text-mint-strong">
                        <Check className="size-3.5" />
                      </span>
                      <div>
                        <p className="font-semibold">
                          {t(`comes_${index}_title`)}
                        </p>
                        <p className="mt-1 text-[0.92rem] leading-relaxed text-muted-foreground">
                          {t(`comes_${index}_body`)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </Reveal>
          </div>
        </Container>
      </section>

      {/* Steps */}
      <Section tone="paper">
        <Container>
          <div className="grid gap-12 lg:grid-cols-12 lg:gap-16">
            <div className="lg:col-span-7">
              <SectionHeading
                size="side"
                kicker={m.switch_steps_kicker()}
                title={t('steps_title')}
                lead={t('steps_lead')}
              />
              <RevealGroup className="relative mt-10 grid gap-8">
                <div
                  aria-hidden
                  className="brand-gradient absolute top-2 bottom-2 left-[1.05rem] w-px opacity-60"
                />
                {range(source.steps).map((index) => (
                  <RevealItem key={index} className="relative flex gap-5">
                    <span className="relative z-10 grid size-[2.15rem] shrink-0 place-items-center rounded-full border border-border bg-white font-mono text-[0.8rem] font-medium">
                      {index}
                    </span>
                    <div className="pt-1">
                      <h3 className="font-semibold">
                        {t(`step_${index}_title`)}
                      </h3>
                      <p className="mt-1.5 leading-relaxed text-muted-foreground">
                        {t(`step_${index}_body`)}
                      </p>
                    </div>
                  </RevealItem>
                ))}
              </RevealGroup>
            </div>
            <div className="grid content-start gap-5 lg:col-span-5 lg:pt-24">
              <Reveal className="rounded-3xl border border-sky/40 bg-sky/[0.07] p-6 sm:p-7">
                <p className="flex items-center gap-2 font-semibold">
                  <Info className="size-4 text-sky-strong" />
                  {m.switch_stays_title()}
                </p>
                <ul className="mt-4 grid gap-4">
                  {range(source.stays).map((index) => (
                    <li key={index}>
                      <p className="font-medium">{t(`stays_${index}_title`)}</p>
                      <p className="mt-1 text-[0.93rem] leading-relaxed text-ink/80">
                        {t(`stays_${index}_body`)}
                      </p>
                    </li>
                  ))}
                </ul>
              </Reveal>
              <Reveal
                delay={0.1}
                className="rounded-3xl border border-border bg-white p-6 sm:p-7"
              >
                <p className="flex items-center gap-2 font-semibold">
                  <Users className="size-4 text-orchid-strong" />
                  {m.switch_coach_title()}
                </p>
                <p className="mt-2 text-[0.93rem] leading-relaxed text-muted-foreground">
                  {t('coach_body')}
                </p>
              </Reveal>
            </div>
          </div>
        </Container>
      </Section>

      {/* Safety */}
      <Section>
        <Container>
          <SectionHeading
            align="center"
            kicker={m.switch_safe_kicker()}
            title={m.switch_safe_title()}
            lead={m.switch_safe_lead()}
          />
          <RevealGroup className="mt-14 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {safety.map(({ icon, key }) => (
              <RevealItem
                key={key}
                className="rounded-3xl border border-border bg-white p-6"
              >
                <span className="grid size-10 place-items-center rounded-2xl bg-ink text-white [&_svg]:size-4">
                  {icon}
                </span>
                <h3 className="mt-5 font-semibold">
                  {msg(`switch_safe_${key}_title`, vars)}
                </h3>
                <p className="mt-2 text-[0.9rem] leading-relaxed text-muted-foreground">
                  {msg(`switch_safe_${key}_body`, vars)}
                </p>
              </RevealItem>
            ))}
          </RevealGroup>
          <p className="mx-auto mt-10 max-w-2xl text-center text-[0.95rem] text-muted-foreground">
            {m.switch_selfhost()}{' '}
            <a
              href={guide}
              className="inline-flex items-center gap-1 font-medium text-ink underline-offset-4 hover:underline"
            >
              {m.switch_cta_docs()}
              <ArrowUpRight className="size-3.5" />
            </a>
          </p>
        </Container>
      </Section>

      {/* FAQ */}
      <Section tone="paper">
        <Container size="narrow">
          <h2 className="display-2 mb-10">{m.switch_faq_title({ name })}</h2>
          <Faq items={faqs} placement={placement} />
        </Container>
      </Section>

      <OtherSources locale={locale} current={source} />

      <CtaBand
        locale={locale}
        placement={`${placement}_final`}
        returnTo={MIGRATION_PATH}
        title={t('final_title')}
        body={t('final_body')}
        secondary={{
          href: localePath(locale, `/compare/${source.compare}`),
          label: m.switch_compare_link({ name }),
        }}
      />
    </>
  );
}

function OtherSources({
  locale,
  current,
}: {
  locale: SupportedLocale;
  current: SwitchSource;
}) {
  const others = SWITCH_SOURCES.filter(({ slug }) => slug !== current.slug);
  return (
    <section className="pt-20 pb-10 sm:pt-24">
      <Container>
        <h2 className="kicker text-muted-foreground">
          {m.switch_other_title()}
        </h2>
        <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {others.map((source) => (
            <li key={source.slug}>
              <Link
                href={localePath(locale, `/switch/${source.slug}`)}
                className="group flex h-full items-center justify-between gap-2 rounded-2xl border border-border bg-white px-4 py-3.5 text-[0.92rem] font-medium transition-shadow hover:shadow-[0_12px_30px_-18px_rgb(5_12_52/0.4)]"
              >
                {m.switch_from({ name: source.name })}
                <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-ink" />
              </Link>
            </li>
          ))}
          <li className="rounded-2xl border border-border bg-white px-4 py-3.5 text-[0.92rem]">
            <p className="font-medium">{m.switch_other_files_title()}</p>
            <p className="mt-1 leading-relaxed text-muted-foreground">
              {m.switch_other_files_body()}
            </p>
          </li>
          <li className="rounded-2xl border border-border bg-white px-4 py-3.5 text-[0.92rem]">
            <p className="font-medium">{m.switch_other_calendars_title()}</p>
            <p className="mt-1 leading-relaxed text-muted-foreground">
              {m.switch_other_calendars_body()}
            </p>
          </li>
        </ul>
      </Container>
    </section>
  );
}
