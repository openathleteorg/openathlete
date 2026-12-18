import { SessionValidationSettingsCard } from '@/components/session-validation-settings-card';
import { TrainingZoneEditor } from '@/components/training-zone-editor/training-zone-editor';
import { useAthleteInfo } from '@/hooks/use-athlete-info';
import { m } from '@/paraglide/messages';
import { useParams } from 'react-router-dom';

export function AthleteSettingsPage() {
  const { athleteId } = useParams<{ athleteId: string }>();
  const { athlete, isCurrentUser } = useAthleteInfo({
    athleteId: athleteId ? Number.parseInt(athleteId, 10) : undefined,
  });

  const pageTitle = isCurrentUser
    ? m.settings()
    : m.settings_of({
        firstName: athlete?.user?.firstName || '',
        lastName: athlete?.user?.lastName || '',
      });

  if (!athleteId) return null;

  return (
    <div className="w-full max-w-3xl p-4 md:p-8 space-y-6">
      <title>{pageTitle}</title>
      <h1 className="text-2xl font-semibold">{pageTitle}</h1>

      <SessionValidationSettingsCard athleteId={parseInt(athleteId, 10)} />

      <TrainingZoneEditor athleteId={parseInt(athleteId, 10)} />
    </div>
  );
}
