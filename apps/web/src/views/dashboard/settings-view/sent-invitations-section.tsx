import { Button } from '@/components/ui/button';
import { m } from '@/paraglide/messages';

import {
  SettingsPanel,
  SettingsRow,
  SettingsRowsSkeleton,
  SettingsSection,
} from './settings-section';

type SentInvitation = {
  id: number;
  email: string;
  createdAt: string | Date;
  /** Said under the date: why this one still waits */
  note?: string;
  /** From when its email can be sent again; absent when it cannot be */
  resendableAt?: Date;
};

const formatDate = (date: string | Date) =>
  new Date(date).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

/** Invitations still waiting for an answer; nothing when there are none. */
export function SentInvitationsSection({
  title,
  description,
  invitations,
  isLoading,
  isCancelling,
  onCancel,
  isResending,
  onResend,
}: {
  title: string;
  description: string;
  invitations?: SentInvitation[];
  isLoading: boolean;
  isCancelling: boolean;
  onCancel: (id: number) => void;
  isResending?: boolean;
  onResend?: (id: number) => void;
}) {
  if (!isLoading && !invitations?.length) return null;

  return (
    <SettingsSection title={title} description={description}>
      {isLoading ? (
        <SettingsRowsSkeleton />
      ) : (
        <SettingsPanel>
          {invitations?.map((invitation) => (
            <SettingsRow
              key={invitation.id}
              stacked
              title={invitation.email}
              description={
                invitation.note
                  ? `${formatDate(invitation.createdAt)} · ${invitation.note}`
                  : formatDate(invitation.createdAt)
              }
            >
              {onResend && invitation.resendableAt && (
                <Button
                  variant="outline"
                  size="sm"
                  data-resend-invitation
                  onClick={() => onResend(invitation.id)}
                  // The API refuses it sooner: an email went out days ago
                  disabled={isResending || invitation.resendableAt > new Date()}
                >
                  {m.invitation_resend()}
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => onCancel(invitation.id)}
                disabled={isCancelling}
              >
                {m.cancel_invitation()}
              </Button>
            </SettingsRow>
          ))}
        </SettingsPanel>
      )}
    </SettingsSection>
  );
}
