import {
  Container,
  Section,
  SectionHeading,
} from '@/components/site/layout-primitives';
import { OrganisationSimulator } from '@/components/site/organisation-offer';
import { Reveal, RevealGroup, RevealItem } from '@/components/site/reveal';
import { supporterPriceVars } from '@/lib/supporter-prices';
import { m } from '@/paraglide/messages';
import { type SupportedLocale, localePath } from '@/utils/locales';
import {
  BadgePercent,
  Code2,
  DatabaseBackup,
  FileDown,
  HeartHandshake,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

function Cards({
  items,
}: {
  items: { icon: ReactNode; title: string; body: string; accent: string }[];
}) {
  return (
    <RevealGroup className="grid gap-4 md:grid-cols-3">
      {items.map((item) => (
        <RevealItem
          key={item.title}
          className="rounded-3xl border border-border bg-white p-6"
        >
          <span
            className={`grid size-10 place-items-center rounded-xl [&_svg]:size-5 ${item.accent}`}
          >
            {item.icon}
          </span>
          <h3 className="mt-4 font-semibold">{item.title}</h3>
          <p className="mt-2 text-[0.92rem] leading-relaxed text-muted-foreground">
            {item.body}
          </p>
        </RevealItem>
      ))}
    </RevealGroup>
  );
}

/**
 * Organisation, for structures with many coaches and athletes: its three
 * arguments, how it differs from the Club plan, the simulator, and the way
 * to the page of the full offer (brand, billing, migration).
 */
export function OrganisationSection({
  locale,
  placement,
}: {
  locale: SupportedLocale;
  placement: string;
}) {
  return (
    <Section tone="paper" id="organisations">
      <Container>
        <div className="grid items-start gap-12 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <SectionHeading
              size="side"
              kicker={m.organisation_kicker()}
              title={m.organisation_title()}
              lead={m.organisation_lead()}
            />
            <p className="mt-6 text-[0.92rem] leading-relaxed text-muted-foreground">
              {m.organisation_versus(supporterPriceVars(locale))}
            </p>
            <p className="mt-6 rounded-2xl border border-mint-strong/40 bg-white p-5 font-medium">
              {m.organisation_promise()}
            </p>
            <Link
              href={localePath(locale, '/organisations')}
              className="mt-6 inline-block font-medium underline underline-offset-4 hover:no-underline"
            >
              {m.organisation_more()}
            </Link>
          </div>
          <Reveal delay={0.1} className="lg:col-span-7">
            <OrganisationSimulator placement={placement} />
          </Reveal>
        </div>
        <div className="mt-12">
          <Cards
            items={[
              {
                icon: <Users />,
                title: m.organisation_point_coaches_title(),
                body: m.organisation_point_coaches_body(),
                accent: 'bg-sky/20 text-sky-strong',
              },
              {
                icon: <HeartHandshake />,
                title: m.organisation_point_athletes_title(),
                body: m.organisation_point_athletes_body(),
                accent: 'bg-mint/30 text-mint-strong',
              },
              {
                icon: <BadgePercent />,
                title: m.organisation_point_commission_title(),
                body: m.organisation_point_commission_body(),
                accent: 'bg-coral/20 text-coral-strong',
              },
            ]}
          />
        </div>
      </Container>
    </Section>
  );
}

/** What protects a structure's work, whatever happens to OpenAthlete */
export function SustainabilitySection() {
  return (
    <Section>
      <Container>
        <SectionHeading
          kicker={m.sustain_kicker()}
          title={m.sustain_title()}
          lead={m.sustain_lead()}
        />
        <div className="mt-12">
          <Cards
            items={[
              {
                icon: <Code2 />,
                title: m.sustain_code_title(),
                body: m.sustain_code_body(),
                accent: 'bg-orchid/20 text-orchid-strong',
              },
              {
                icon: <FileDown />,
                title: m.sustain_export_title(),
                body: m.sustain_export_body(),
                accent: 'bg-sky/20 text-sky-strong',
              },
              {
                icon: <DatabaseBackup />,
                title: m.sustain_backups_title(),
                body: m.sustain_backups_body(),
                accent: 'bg-mint/30 text-mint-strong',
              },
            ]}
          />
        </div>
      </Container>
    </Section>
  );
}
