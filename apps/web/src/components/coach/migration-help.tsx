import { m } from '@/paraglide/messages';
import { purchaseChannel } from '@/utils/capacitor';
import { CONTACT_EMAIL } from '@/utils/coach-plans';
import { cn } from '@/utils/shadcn';

/**
 * Coaches who leave TrainingPeaks or Nolio are helped to bring their
 * athletes, by email. Web only: the mobile apps say nothing of it, as they
 * point to nothing outside the store.
 */
export function MigrationHelp({ className }: { className?: string }) {
  if (purchaseChannel() !== 'stripe') return null;
  const subject = encodeURIComponent(m.coach_migration_help_subject());
  return (
    <p className={cn('text-pretty', className)} data-migration-help>
      <a
        href={`mailto:${CONTACT_EMAIL}?subject=${subject}`}
        className="underline underline-offset-4 hover:no-underline"
      >
        {m.coach_migration_help()}
      </a>
    </p>
  );
}
