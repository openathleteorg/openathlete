import { m } from '@/paraglide/messages';
import { MigrationView } from '@/views/dashboard/migration-view';

export function MigrationPage() {
  return (
    <>
      <title>{m.migration_title()}</title>
      <MigrationView />
    </>
  );
}
