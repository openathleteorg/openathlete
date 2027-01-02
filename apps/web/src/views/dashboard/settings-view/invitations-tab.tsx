import {
  useAcceptInvitationMutation,
  useGetPendingInvitationsQuery,
  useRejectInvitationMutation,
} from '@/api/athlete';
import {
  useAcceptInvitationMutation as useCoachAcceptInvitationMutation,
  useGetPendingInvitationsQuery as useCoachGetPendingInvitationsQuery,
  useRejectInvitationMutation as useCoachRejectInvitationMutation,
  useConfirmInvitationEmailMutation,
} from '@/api/coach';
import { PaywallDialog } from '@/components/paywall';
import { Button } from '@/components/ui/button';
import { useUserRoles } from '@/contexts/auth';
import { m } from '@/paraglide/messages';
import { athleteLimitOf } from '@/utils/coach-plans';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';

import {
  SettingsEmpty,
  SettingsPanel,
  SettingsRow,
  SettingsRowsSkeleton,
  SettingsSection,
} from './settings-section';

type Invitation = {
  id: number;
  name: string;
  email: string;
};

function InvitationRows({
  invitations,
  isPending,
  onAccept,
  onReject,
}: {
  invitations: Invitation[];
  isPending: boolean;
  onAccept: (id: number) => void;
  onReject: (id: number) => void;
}) {
  return (
    <SettingsPanel>
      {invitations.map((invitation) => (
        <SettingsRow
          key={invitation.id}
          stacked
          title={invitation.name}
          description={invitation.email}
        >
          <Button
            variant="outline"
            size="sm"
            className="flex-1 sm:flex-none"
            onClick={() => onReject(invitation.id)}
            disabled={isPending}
          >
            {m.reject()}
          </Button>
          <Button
            size="sm"
            className="flex-1 sm:flex-none"
            onClick={() => onAccept(invitation.id)}
            disabled={isPending}
          >
            {m.accept()}
          </Button>
        </SettingsRow>
      ))}
    </SettingsPanel>
  );
}

export function InvitationsTab() {
  const roles = useUserRoles();
  const isAthlete = roles?.includes('ATHLETE');
  const isCoach = roles?.includes('COACH');

  // Athlete invitations (invitations from coaches)
  const { data: athleteInvitations, isLoading: athleteInvitationsLoading } =
    useGetPendingInvitationsQuery({
      enabled: isAthlete,
    });

  const acceptAthleteInvitation = useAcceptInvitationMutation({
    onSuccess: (result) => {
      // The coach has no room left: the answer waits for them
      if (result?.waiting) toast.info(m.invitation_accepted_waiting());
      else toast.success(m.invitation_accepted());
    },
    onError: (error: unknown) => {
      // The coach's plan is full: the athlete can only tell them
      toast.error(
        athleteLimitOf(error) !== null
          ? m.join_link_limit_reached()
          : m.failed_to_accept_invitation(),
      );
    },
  });

  const rejectAthleteInvitation = useRejectInvitationMutation({
    onSuccess: () => {
      toast.success(m.invitation_rejected());
    },
    onError: () => {
      toast.error(m.failed_to_reject_invitation());
    },
  });

  // Coach invitations (invitations from athletes)
  const { data: coachInvitations, isLoading: coachInvitationsLoading } =
    useCoachGetPendingInvitationsQuery({
      enabled: isCoach,
    });

  // The link of the invitation email proves the coach reads that mailbox
  const [searchParams] = useSearchParams();
  const emailToken = searchParams.get('coach-invitation');
  const { mutate: confirmEmail, isPending: isConfirming } =
    useConfirmInvitationEmailMutation();
  useEffect(() => {
    if (emailToken) confirmEmail(emailToken);
  }, [emailToken, confirmEmail]);
  const unconfirmed = coachInvitations?.find(
    (invitation) => invitation.emailUnconfirmed,
  );
  const answerable = coachInvitations?.filter(
    (invitation) => !invitation.emailUnconfirmed,
  );

  const [limitReached, setLimitReached] = useState(false);
  const acceptCoachInvitation = useCoachAcceptInvitationMutation({
    onSuccess: () => {
      toast.success(m.invitation_accepted());
    },
    onError: (error: unknown) => {
      // The coach's own limit: the plans that lift it
      if (athleteLimitOf(error) !== null) setLimitReached(true);
      else toast.error(m.failed_to_accept_invitation());
    },
  });

  const rejectCoachInvitation = useCoachRejectInvitationMutation({
    onSuccess: () => {
      toast.success(m.invitation_rejected());
    },
    onError: () => {
      toast.error(m.failed_to_reject_invitation());
    },
  });

  const isLoading =
    athleteInvitationsLoading || coachInvitationsLoading || isConfirming;
  const hasInvitations =
    (athleteInvitations && athleteInvitations.length > 0) ||
    (coachInvitations && coachInvitations.length > 0);

  if (isLoading) return <SettingsRowsSkeleton />;

  if (!hasInvitations) {
    return <SettingsEmpty>{m.no_pending_invitations()}</SettingsEmpty>;
  }

  return (
    <div className="space-y-8">
      {isAthlete && athleteInvitations && athleteInvitations.length > 0 && (
        <SettingsSection
          title={m.invitations_from_coaches()}
          description={m.invitations_from_coaches_description()}
        >
          <InvitationRows
            invitations={athleteInvitations.map((invitation) => ({
              id: invitation.athleteInvitationId,
              name: `${invitation.user.firstName} ${invitation.user.lastName}`,
              email: invitation.user.email,
            }))}
            isPending={
              acceptAthleteInvitation.isPending ||
              rejectAthleteInvitation.isPending
            }
            onAccept={(id) => acceptAthleteInvitation.mutate(id)}
            onReject={(id) => rejectAthleteInvitation.mutate(id)}
          />
        </SettingsSection>
      )}

      {isCoach && coachInvitations && coachInvitations.length > 0 && (
        <SettingsSection
          title={m.invitations_from_athletes()}
          description={m.invitations_from_athletes_description()}
        >
          {unconfirmed && (
            <SettingsPanel>
              <SettingsRow
                title={m.coach_invitation_confirm_title()}
                description={m.coach_invitation_confirm_body({
                  email: unconfirmed.email,
                })}
              />
            </SettingsPanel>
          )}
          {answerable && answerable.length > 0 && (
            <InvitationRows
              invitations={answerable.map((invitation) => ({
                id: invitation.coachInvitationId,
                name: `${invitation.athleteUser.firstName} ${invitation.athleteUser.lastName}`,
                email: invitation.athleteUser.email,
              }))}
              isPending={
                acceptCoachInvitation.isPending ||
                rejectCoachInvitation.isPending
              }
              onAccept={(id) => acceptCoachInvitation.mutate(id)}
              onReject={(id) => rejectCoachInvitation.mutate(id)}
            />
          )}
        </SettingsSection>
      )}
      <PaywallDialog
        open={limitReached}
        onOpenChange={setLimitReached}
        reason="athlete-limit"
        analyticsSource="invitations_tab"
      />
    </div>
  );
}
