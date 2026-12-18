import { CONTACT_EMAIL } from '@/config';
import type { useMessageLocale } from '@/i18n/client';
import { migrationHelpUrl } from '@/lib/links';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import { Users } from 'lucide-react';

import { buttonStyles } from './button';
import { TrackedLink } from './tracked-link';

/**
 * Coaches who change tools with a team: an account, then the app's help
 * form (`?start=migration-help`), or an email. No discount is shown: the
 * personal code is a gesture given to whoever writes, never a public price.
 */
export function MigrationHelp({
  placement,
  locale,
  className,
}: {
  /** Where it shows, for cta_clicked and the signup's UTM */
  placement: string;
  /** The locale the surrounding text is written in */
  locale?: ReturnType<typeof useMessageLocale>;
  className?: string;
}) {
  const options = locale ? { locale } : undefined;
  const subject = m.migration_help_subject({}, options);
  const where = `${placement}_migration_help`;
  return (
    <div
      className={cn(
        'flex flex-col gap-4 rounded-2xl border border-border bg-white px-5 py-4 text-left sm:flex-row sm:items-center sm:justify-between',
        className,
      )}
      data-migration-help
    >
      <p className="max-w-2xl text-[0.93rem] leading-relaxed text-pretty text-ink/80">
        {m.migration_help({}, options)}
      </p>
      <div className="flex shrink-0 flex-col items-start gap-1.5 sm:items-end">
        <TrackedLink
          href={migrationHelpUrl(where)}
          event="cta_clicked"
          properties={{ placement: where, cta: 'migration_help' }}
          className={buttonStyles({ size: 'md' })}
        >
          <Users />
          {m.migration_help_cta({}, options)}
        </TrackedLink>
        <a
          href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}`}
          className="text-[0.85rem] text-muted-foreground underline underline-offset-4 hover:no-underline"
        >
          {m.migration_help_write({}, options)}
        </a>
      </div>
    </div>
  );
}
