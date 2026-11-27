import { CONTACT_EMAIL } from '@/config';
import type { useMessageLocale } from '@/i18n/client';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';

/**
 * Coaches who leave TrainingPeaks or Nolio are helped to bring their
 * athletes, by email. No discount is shown: the personal code is a
 * gesture given to whoever writes, never a public price.
 */
export function MigrationHelp({
  locale,
  className,
}: {
  /** The locale the surrounding text is written in */
  locale?: ReturnType<typeof useMessageLocale>;
  className?: string;
}) {
  const options = locale ? { locale } : undefined;
  const subject = m.migration_help_subject({}, options);
  return (
    <p className={cn('text-pretty', className)} data-migration-help>
      <a
        href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}`}
        className="underline underline-offset-4 hover:no-underline"
      >
        {m.migration_help({}, options)}
      </a>
    </p>
  );
}
