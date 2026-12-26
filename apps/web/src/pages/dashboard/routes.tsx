import { m } from '@/paraglide/messages';
import { CoachRoutesView } from '@/views/dashboard/coach-routes-view';

export function CoachRoutesPage() {
  return (
    <>
      <title>{m.coach_routes()}</title>
      <CoachRoutesView />
    </>
  );
}
