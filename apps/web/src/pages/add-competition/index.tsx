import { m } from '@/paraglide/messages';
import { AddCompetitionView } from '@/views/add-competition/add-competition-view';

export default function AddCompetitionPage() {
  return (
    <>
      <title>{m.competition_import_meta_title()}</title>
      <AddCompetitionView />
    </>
  );
}
