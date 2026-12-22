import {
  useCancelAthleteInvitationMutation,
  useGetMyCoachedAthletesQuery,
  useGetSentAthleteInvitationsQuery,
  useInviteAthleteMutation,
  useRemoveAthleteMutation,
  useResendAthleteInvitationMutation,
} from '@/api/athlete';
import { GroupsManager } from '@/components/clubs/groups-manager';
import { CoachJoinLinkCard } from '@/components/coach-join-link';
import { AddDemoAthlete, DemoBadge } from '@/components/coach/demo-athlete';
import { ConfirmAction } from '@/components/confirm-action';
import { InviteAthleteDialog } from '@/components/invite-athlete-dialog/invite-athlete.dialog';
import { ActivityAlertSettings } from '@/components/messages/activity-alert-settings';
import { PaywallDialog } from '@/components/paywall';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAthleteLimit } from '@/hooks/use-feature-access';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getPath } from '@/routes/paths';
import { isAxiosError } from 'axios';
import { MoreHorizontal } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import { invitationResendableAt } from '@openathlete/shared';

import { SentInvitationsSection } from './sent-invitations-section';
import {
  SettingsEmpty,
  SettingsPanel,
  SettingsRow,
  SettingsRowsSkeleton,
  SettingsSection,
} from './settings-section';

const isDemo = (athlete: { user?: { demoOwnerId: number | null } }) =>
  athlete.user?.demoOwnerId != null;

export function AthletesTab() {
  const { data: athletes, isPending: isLoadingAthletes } =
    useGetMyCoachedAthletesQuery();
  const nav = useNavigate();
  const [alertsAthleteId, setAlertsAthleteId] = useState<number | null>(null);
  const { data: sentInvitations, isLoading: sentInvitationsLoading } =
    useGetSentAthleteInvitationsQuery({ enabled: true });
  const [deleteAthleteDialog, setDeleteAthleteDialog] = useState<number | null>(
    null,
  );
  const [inviteAthleteDialog, setInviteAthleteDialog] = useState(false);
  const [paywallOpen, setPaywallOpen] = useState(false);

  const { maxAthletes, isLoading: isLoadingLimit } = useAthleteLimit();
  // Athletes coached through a club do not count towards the plan's limit,
  // nor does the demo athlete
  const currentAthleteCount =
    athletes?.filter((athlete) => !athlete.club && !isDemo(athlete)).length ||
    0;
  const removing = athletes?.find(
    (athlete) => athlete.athleteId === deleteAthleteDialog,
  );
  const canAddAthlete = useMemo(() => {
    if (maxAthletes === null) return true; // Unlimited
    return currentAthleteCount < maxAthletes;
  }, [maxAthletes, currentAthleteCount]);
  const removeAthleteMutation = useRemoveAthleteMutation();
  const inviteAthleteMutation = useInviteAthleteMutation({
    onSuccess: () => {
      setInviteAthleteDialog(false);
      toast.success(m.athlete_invited_successfully());
    },
  });
  const resendInvitationMutation = useResendAthleteInvitationMutation();
  const cancelInvitationMutation = useCancelAthleteInvitationMutation({
    onSuccess: () => {
      toast.success(m.invitation_cancelled());
    },
    onError: () => {
      toast.error(m.failed_to_cancel_invitation());
    },
  });
  return (
    <div className="space-y-8">
      <Dialog
        open={alertsAthleteId !== null}
        onOpenChange={(open) => !open && setAlertsAthleteId(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{m.activity_alert_settings_title()}</DialogTitle>
          </DialogHeader>
          {alertsAthleteId !== null && (
            <ActivityAlertSettings
              key={alertsAthleteId}
              athleteId={alertsAthleteId}
            />
          )}
        </DialogContent>
      </Dialog>
      <SettingsSection
        // How much room the plan leaves, before the invitation says so
        title={
          maxAthletes !== null && currentAthleteCount > 0
            ? m.coach_roster_count({
                count: currentAthleteCount,
                max: maxAthletes,
              })
            : undefined
        }
        action={
          <Button
            size="sm"
            // Until the athletes and the plan are known, the click could
            // not tell an invitation from the limit
            disabled={isLoadingAthletes || isLoadingLimit}
            onClick={() => {
              if (canAddAthlete) {
                setInviteAthleteDialog(true);
              } else {
                setPaywallOpen(true);
              }
            }}
          >
            {m.invite_athlete()}
          </Button>
        }
      >
        {isLoadingAthletes ? (
          <SettingsRowsSkeleton count={10} />
        ) : !athletes?.length ? (
          <>
            <SettingsEmpty>{m.no_athletes_yet()}</SettingsEmpty>
            <AddDemoAthlete />
          </>
        ) : (
          <SettingsPanel>
            {athletes.map((athlete) => (
              <SettingsRow
                key={athlete.athleteId}
                title={
                  <span className="inline-flex flex-wrap items-center gap-2">
                    {`${athlete.user?.firstName} ${athlete.user?.lastName}`}
                    {isDemo(athlete) && <DemoBadge />}
                  </span>
                }
                description={
                  isDemo(athlete)
                    ? undefined
                    : athlete.club
                      ? `${athlete.user?.email} · ${m.via_club({ club: athlete.club.name })}`
                      : athlete.user?.email
                }
              >
                <Button
                  variant="outline"
                  size="sm"
                  className="hidden sm:inline-flex"
                  onClick={() =>
                    nav(
                      getPath(['dashboard', 'calendar']) +
                        `/${athlete.athleteId}`,
                    )
                  }
                >
                  {m.view_calendar()}
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="max-md:w-11"
                      aria-label={`${m.actions()} ${athlete.user?.firstName} ${athlete.user?.lastName}`}
                    >
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      className="sm:hidden"
                      onClick={() =>
                        nav(
                          getPath(['dashboard', 'calendar']) +
                            `/${athlete.athleteId}`,
                        )
                      }
                    >
                      {m.view_calendar()}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => setAlertsAthleteId(athlete.athleteId)}
                    >
                      {m.activity_alert_settings_title()}
                    </DropdownMenuItem>
                    {/* The club, not the coach, ends a club's link */}
                    {!athlete.club && (
                      <DropdownMenuItem
                        variant="destructive"
                        data-remove-athlete
                        onClick={() =>
                          setDeleteAthleteDialog(athlete.athleteId)
                        }
                      >
                        {m.delete_()}
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </SettingsRow>
            ))}
          </SettingsPanel>
        )}
      </SettingsSection>
      <GroupsManager
        clubId={null}
        canManage
        // A demo athlete joins no group (the API refuses it too)
        athletes={(athletes ?? [])
          .filter((athlete) => !isDemo(athlete))
          .map((athlete) => ({
            id: athlete.athleteId,
            name: `${athlete.user?.firstName} ${athlete.user?.lastName}`,
            detail: athlete.user?.email,
          }))}
      />
      <SettingsSection
        title={m.join_link_title()}
        description={m.join_link_description()}
      >
        <SettingsPanel padded className="divide-y-0">
          <CoachJoinLinkCard
            framed={false}
            withHeader={false}
            source="settings"
          />
        </SettingsPanel>
      </SettingsSection>
      <SentInvitationsSection
        title={m.sent_invitations_to_athletes()}
        description={m.sent_invitations_to_athletes_description()}
        invitations={sentInvitations?.map((invitation) => ({
          id: invitation.athleteInvitationId,
          email: invitation.email,
          createdAt: invitation.createdAt,
          note: invitation.remindedAt
            ? m.invitation_reminded_on({
                date: new Date(invitation.remindedAt).toLocaleDateString(
                  getLocale(),
                  { day: 'numeric', month: 'long' },
                ),
              })
            : undefined,
          resendableAt: invitation.remindersStoppedAt
            ? undefined
            : invitationResendableAt(invitation),
        }))}
        isLoading={sentInvitationsLoading}
        isCancelling={cancelInvitationMutation.isPending}
        onCancel={(id) => cancelInvitationMutation.mutate(id)}
        isResending={resendInvitationMutation.isPending}
        onResend={(id) =>
          resendInvitationMutation.mutate(id, {
            onSuccess: () => toast.success(m.invitation_resent()),
            onError: (error) =>
              toast.error(
                isAxiosError(error) && error.response?.status === 429
                  ? m.reminder_too_soon()
                  : m.reminder_failed(),
              ),
          })
        }
      />

      <InviteAthleteDialog
        open={inviteAthleteDialog}
        onClose={() => setInviteAthleteDialog(false)}
        onInvite={(email) => inviteAthleteMutation.mutate({ email })}
        isLoading={inviteAthleteMutation.isPending}
        onLimitReached={() => setPaywallOpen(true)}
      />
      <ConfirmAction
        open={!!deleteAthleteDialog}
        onClose={() => setDeleteAthleteDialog(null)}
        onConfirm={() => {
          if (deleteAthleteDialog) {
            removeAthleteMutation.mutate(deleteAthleteDialog);
          }
          setDeleteAthleteDialog(null);
        }}
        title={
          removing && isDemo(removing)
            ? m.coach_demo_remove()
            : m.delete_athlete()
        }
        message={
          removing && isDemo(removing)
            ? m.coach_demo_remove_confirm()
            : m.confirm_delete_athlete()
        }
        isLoading={removeAthleteMutation.isPending}
      />
      <PaywallDialog
        open={paywallOpen}
        onOpenChange={setPaywallOpen}
        reason="athlete-limit"
        analyticsSource="settings_athletes_tab"
      />
    </div>
  );
}
