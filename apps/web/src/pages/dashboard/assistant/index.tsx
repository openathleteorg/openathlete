import { CoachAssistantView } from '@/components/coach-assistant/coach-assistant-view';
import { FeatureGate } from '@/components/supporter-perks/locks';
import { m } from '@/paraglide/messages';
import { useParams } from 'react-router-dom';

import { Feature } from '@openathlete/shared';

export function CoachAssistantPage() {
  const { athleteId } = useParams<{ athleteId: string }>();

  return (
    <>
      <title>{m.coach_assistant_title()}</title>
      <FeatureGate feature={Feature.COACH_ASSISTANT} place="coach_assistant">
        <CoachAssistantView key={athleteId} athleteId={Number(athleteId)} />
      </FeatureGate>
    </>
  );
}

export default CoachAssistantPage;
