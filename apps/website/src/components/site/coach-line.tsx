import { Container } from '@/components/site/layout-primitives';
import { TrackedLink } from '@/components/site/tracked-link';
import { m } from '@/paraglide/messages';
import { type SupportedLocale, localePath } from '@/utils/locales';
import { ArrowRight } from 'lucide-react';

/** One line for the coaches among a page's readers, toward /coaches */
export function CoachLine({
  locale,
  placement,
  body,
}: {
  locale: SupportedLocale;
  placement: string;
  body: string;
}) {
  const where = `${placement}_coach`;
  return (
    <section className="pb-8">
      <Container size="narrow">
        <p className="text-pretty text-muted-foreground">
          {body}{' '}
          <TrackedLink
            href={localePath(locale, '/coaches')}
            event="cta_clicked"
            properties={{ placement: where, cta: 'coaches' }}
            className="inline-flex items-center gap-1 font-medium text-ink underline underline-offset-4 hover:no-underline"
          >
            {m.coach_line_link()}
            <ArrowRight className="size-3.5" />
          </TrackedLink>
        </p>
      </Container>
    </section>
  );
}
