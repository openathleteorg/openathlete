import { useInstanceInfoQuery } from '@/api/instance';
import { useGetMeQuery } from '@/api/user';
import { MigrationHelpDialog } from '@/components/coach/migration-help-request';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { cn } from '@/utils/shadcn';
import { useState } from 'react';
import { Link } from 'react-router-dom';

/**
 * Coaches who leave TrainingPeaks or intervals.icu bring their plans, library and
 * metrics themselves, through the import page, or with the instance's team
 * when it has one. `onNavigate` closes the dialog that shows the link.
 */
export function MigrationHelp({
  className,
  onNavigate,
  source = 'coach_offer',
}: {
  className?: string;
  onNavigate?: () => void;
  /** Where it shows, for migration_help_requested */
  source?: string;
}) {
  return (
    <p className={cn('text-pretty', className)} data-migration-help>
      <Link
        to={`${getPath(['dashboard', 'migration'])}?from=coach_offer`}
        onClick={onNavigate}
        className="underline underline-offset-4 hover:no-underline"
      >
        {m.coach_migration_help()}
      </Link>{' '}
      <MigrationHelpWithUs source={source} />
    </p>
  );
}

/**
 * "Or do it with us": the help form in a dialog. Nothing on an instance
 * without MIGRATION_HELP_NOTIFY_EMAIL, so a self-hosted one never offers it.
 */
export function MigrationHelpWithUs({
  source,
  label = m.coach_migration_help_with_us(),
  className,
}: {
  source: string;
  label?: string;
  className?: string;
}) {
  const { data: instance } = useInstanceInfoQuery();
  const { data: me } = useGetMeQuery();
  const [open, setOpen] = useState(false);
  if (!instance?.migrationHelp) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          'font-medium underline underline-offset-4 hover:no-underline',
          className,
        )}
        data-migration-help-with-us
      >
        {label}
      </button>
      <MigrationHelpDialog
        open={open}
        onClose={() => setOpen(false)}
        defaultTool={me?.coachCurrentTool ?? null}
        source={source}
      />
    </>
  );
}
