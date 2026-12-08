import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { cn } from '@/utils/shadcn';
import { Link } from 'react-router-dom';

/**
 * Coaches who leave TrainingPeaks or intervals.icu bring their plans, library and
 * metrics themselves, through the import page. `onNavigate` closes the
 * dialog that shows the link.
 */
export function MigrationHelp({
  className,
  onNavigate,
}: {
  className?: string;
  onNavigate?: () => void;
}) {
  return (
    <p className={cn('text-pretty', className)} data-migration-help>
      <Link
        to={`${getPath(['dashboard', 'migration'])}?from=coach_offer`}
        onClick={onNavigate}
        className="underline underline-offset-4 hover:no-underline"
      >
        {m.coach_migration_help()}
      </Link>
    </p>
  );
}
