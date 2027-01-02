import {
  useAthletesAiAccessQuery,
  useRequestAiAccessMutation,
} from '@/api/coach';
import { useMcpConnectionsQuery } from '@/api/mcp';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { isAxiosError } from 'axios';
import { Info } from 'lucide-react';
import { toast } from 'sonner';

import {
  AI_ACCESS_REQUEST_EVERY_DAYS,
  AthleteAiAccessDto,
  McpConnection,
} from '@openathlete/shared';

import {
  SettingsEmpty,
  SettingsPanel,
  SettingsRow,
  SettingsSection,
} from '../settings-section';

const DAY_MS = 24 * 3_600_000;

/** An agent that only sends activities reads nobody's data */
const readsData = ({ scopes, expiresAt }: McpConnection) =>
  (scopes.includes('read') || scopes.includes('write')) &&
  (!expiresAt || new Date(expiresAt) > new Date());

/**
 * For coaches: the athletes whose data their AI assistant cannot use yet,
 * with a button to ask each of them (the API allows one email every few days).
 */
export function AthletesAiAccessSection() {
  const { data: athletes } = useAthletesAiAccessQuery();
  const { data: connections } = useMcpConnectionsQuery();
  if (!athletes || athletes.length === 0) return null;

  const missing = athletes.filter((athlete) => !athlete.allowed);
  return (
    <SettingsSection
      title={m.coach_ai_requests_title()}
      description={
        missing.length > 0 ? m.coach_ai_requests_description() : undefined
      }
    >
      {missing.length > 0 && connections?.some(readsData) ? (
        // Already there when the page opens: nothing to interrupt for
        <Alert role="note" data-ai-access-notice>
          <Info />
          <AlertDescription>{m.coach_ai_requests_notice()}</AlertDescription>
        </Alert>
      ) : null}
      {missing.length === 0 ? (
        <SettingsEmpty>{m.coach_ai_requests_all_allowed()}</SettingsEmpty>
      ) : (
        <SettingsPanel role="list" aria-label={m.coach_ai_requests_title()}>
          {missing.map((athlete) => (
            <AthleteRow key={athlete.athleteId} athlete={athlete} />
          ))}
        </SettingsPanel>
      )}
    </SettingsSection>
  );
}

function AthleteRow({ athlete }: { athlete: AthleteAiAccessDto }) {
  const request = useRequestAiAccessMutation();
  const name = `${athlete.firstName} ${athlete.lastName}`.trim();
  const askedAt = athlete.askedAt ? new Date(athlete.askedAt) : null;
  const askedRecently =
    askedAt !== null &&
    Date.now() - askedAt.getTime() < AI_ACCESS_REQUEST_EVERY_DAYS * DAY_MS;

  return (
    <SettingsRow
      role="listitem"
      title={name}
      description={
        askedAt
          ? m.coach_ai_requests_asked_on({
              date: askedAt.toLocaleDateString(getLocale(), {
                day: 'numeric',
                month: 'long',
              }),
            })
          : undefined
      }
    >
      {askedRecently ? null : (
        <Button
          variant="outline"
          size="sm"
          className="max-md:h-11"
          aria-label={m.coach_ai_requests_ask_label({ name })}
          disabled={request.isPending}
          onClick={() =>
            request.mutate(athlete.athleteId, {
              onSuccess: () =>
                toast.success(m.coach_ai_requests_sent({ name })),
              onError: (error) =>
                toast.error(
                  isAxiosError(error) && error.response?.status === 429
                    ? m.reminder_too_soon()
                    : m.reminder_failed(),
                ),
            })
          }
        >
          {m.coach_ai_requests_ask()}
        </Button>
      )}
    </SettingsRow>
  );
}
