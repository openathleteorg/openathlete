import { useCoachAiAccessQuery, useSetCoachAiAccessMutation } from '@/api/mcp';
import { Switch } from '@/components/ui/switch';
import { m } from '@/paraglide/messages';
import { toast } from 'sonner';

import {
  SettingsPanel,
  SettingsRow,
  SettingsSection,
} from './settings-section';

/**
 * Whose AI assistants may use the athlete's data, coach by coach. Apart from
 * the athlete's own AI settings: those are about the AI they use themselves.
 */
export function CoachAiAccessSection() {
  const { data: coaches } = useCoachAiAccessQuery();
  const setAccess = useSetCoachAiAccessMutation();
  if (!coaches?.length) return null;

  return (
    <SettingsSection
      title={m.mcp_coach_access_title()}
      description={m.mcp_coach_access_description()}
    >
      <SettingsPanel>
        {coaches.map((coach) => {
          const name = `${coach.firstName} ${coach.lastName}`.trim();
          const id = `coach-ai-access-${coach.coachUserId}`;
          const allowed = coach.grantedAt !== null;
          return (
            <SettingsRow
              key={coach.coachUserId}
              title={<label htmlFor={id}>{name}</label>}
              description={
                allowed
                  ? m.mcp_coach_access_allowed()
                  : m.mcp_coach_access_refused()
              }
            >
              <Switch
                id={id}
                checked={allowed}
                disabled={setAccess.isPending}
                onCheckedChange={(next) =>
                  setAccess.mutate(
                    { coachUserId: coach.coachUserId, allowed: next },
                    {
                      onError: () => toast.error(m.mcp_coach_access_failed()),
                    },
                  )
                }
              />
            </SettingsRow>
          );
        })}
      </SettingsPanel>
    </SettingsSection>
  );
}
