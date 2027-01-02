import {
  useClubFollowMutation,
  useClubInvitationsQuery,
  useClubQuery,
  useDeleteClubMutation,
  useRemoveClubMemberMutation,
  useTransferClubMutation,
  useUpdateClubMemberMutation,
  useUpdateClubMutation,
} from '@/api/club';
import { useSupporterBadges } from '@/api/subscription';
import {
  ClubCapacityLine,
  ClubLimitPanel,
} from '@/components/clubs/club-capacity';
import { ClubPlanPanel } from '@/components/clubs/club-plan';
import { clubRoleLabel } from '@/components/clubs/club-role';
import { GroupsManager } from '@/components/clubs/groups-manager';
import { NameDialog } from '@/components/clubs/name-dialog';
import { ClubExportPanel } from '@/components/clubs/organisation-plan';
import { ConfirmAction } from '@/components/confirm-action';
import { PaywallDialog } from '@/components/paywall';
import { SupporterBadge } from '@/components/supporter-perks/supporter-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuthContext } from '@/contexts/auth';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { purchaseChannel } from '@/utils/capacitor';
import {
  blockedInvitations,
  clubIsFull,
  toastClubError,
} from '@/utils/club-capacity';
import { useClubPlanConfirmation } from '@/utils/club-plan';
import { athleteLimitOf } from '@/utils/coach-plans';
import { ArrowLeft, MoreHorizontal } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';

import {
  CLUB_NAME_MAX,
  ClubMemberDto,
  ClubRole,
  isClubAdmin,
  isClubCoach,
  isClubStaff,
} from '@openathlete/shared';

import {
  SettingsEmpty,
  SettingsPanel,
  SettingsRow,
  SettingsRowsSkeleton,
  SettingsSection,
} from '../settings-section';
import { ClubInvitationsSection } from './club-invitations-section';
import { ClubJoinLinksSection } from './club-join-links-section';
import { ClubSessionsSection } from './club-sessions-section';

const clubsTab = `${getPath(['dashboard', 'settings'])}?tab=clubs`;

type Assignable = Exclude<ClubRole, 'OWNER'>;

const fullName = (member: ClubMemberDto) =>
  `${member.firstName} ${member.lastName}`;

type Pending =
  | { kind: 'remove'; member: ClubMemberDto }
  | { kind: 'transfer'; member: ClubMemberDto }
  | { kind: 'leave' }
  | { kind: 'delete' }
  | { kind: 'rename' }
  | null;

export function ClubDetail({ clubId }: { clubId: number }) {
  const navigate = useNavigate();
  const { user } = useAuthContext();
  const { data: club, isPending, isError, refetch } = useClubQuery(clubId);
  const [searchParams] = useSearchParams();
  const [pending, setPending] = useState<Pending>(null);
  const close = () => setPending(null);

  const updateMember = useUpdateClubMemberMutation(clubId);
  const removeMember = useRemoveClubMemberMutation(clubId);
  const follow = useClubFollowMutation(clubId);
  const [limitReached, setLimitReached] = useState(false);
  const transfer = useTransferClubMutation(clubId);
  const update = useUpdateClubMutation(clubId);
  const deleteClub = useDeleteClubMutation();
  const failed = (error: unknown) => toastClubError(error);

  const role = club?.role;
  // A club at the limit of its plan keeps everyone and everything it runs;
  // only new members are refused
  const capacity = club?.capacity ?? null;
  const full = clubIsFull(capacity);
  // Shared with the invitations section below: one request
  const { data: invitations } = useClubInvitationsQuery(
    clubId,
    full && isClubAdmin(role),
  );
  const blocked = blockedInvitations(capacity, invitations);
  // The owner's, on the web: the mobile apps sell no Club plan and say
  // nothing of one. A full club on the free plan has the offer above
  const showsPlan =
    role === 'OWNER' &&
    purchaseChannel() === 'stripe' &&
    Boolean(club?.billing) &&
    !(full && capacity?.plan === 'free' && !club?.billing?.online);
  // Back from the payment page before Stripe told the API: ask again
  const awaitsPlan =
    searchParams.get('club_plan') === 'success' &&
    capacity?.plan === 'free' &&
    !club?.billing?.online;
  useClubPlanConfirmation(awaitsPlan, refetch);
  const badges = useSupporterBadges(
    club?.members.map((member) => member.userId) ?? [],
  );
  const staff = useMemo(
    () => club?.members.filter((member) => isClubStaff(member.role)) ?? [],
    [club],
  );
  const athletes = useMemo(
    () => club?.members.filter((member) => member.role === 'ATHLETE') ?? [],
    [club],
  );

  if (isPending) return <SettingsRowsSkeleton count={4} />;
  if (isError || !club) {
    return (
      <div className="space-y-4">
        <SettingsEmpty>{m.club_not_found()}</SettingsEmpty>
        <Button asChild variant="outline">
          <Link to={clubsTab}>{m.club_back_to_clubs()}</Link>
        </Button>
      </div>
    );
  }

  const isMe = (member: ClubMemberDto) => member.userId === user?.userId;
  const canManage = (member: ClubMemberDto) =>
    !isMe(member) &&
    isClubAdmin(role) &&
    member.role !== 'OWNER' &&
    (member.role !== 'ADMIN' || role === 'OWNER');
  // Nobody is made an athlete: they join as one, as the coaches then see
  // their training
  const rolesFor = (member: ClubMemberDto): Assignable[] =>
    (['ADMIN', 'COACH', 'ASSISTANT'] as const).filter(
      (next) => next !== member.role && (next !== 'ADMIN' || role === 'OWNER'),
    );

  // Where plans are sold, a coach follows the club's athletes one by one,
  // each counting in their own limit; elsewhere the club opens them all
  const followable = (member: ClubMemberDto) =>
    capacity !== null && member.follow !== null && member.athleteId !== null;
  const opensCalendar = (member: ClubMemberDto) =>
    member.role === 'ATHLETE' &&
    member.athleteId !== null &&
    isClubStaff(role) &&
    (capacity === null || member.follow === 'club' || member.follow === 'own');
  const setFollow = (member: ClubMemberDto, next: boolean) =>
    follow.mutate(
      { athleteId: member.athleteId as number, follow: next },
      {
        onSuccess: () =>
          toast.success(
            next
              ? m.club_follow_done({ name: fullName(member) })
              : m.club_unfollow_done({ name: fullName(member) }),
          ),
        onError: (error) => {
          if (athleteLimitOf(error) !== null) setLimitReached(true);
          else failed(error);
        },
      },
    );

  const memberRow = (member: ClubMemberDto) => (
    <SettingsRow
      key={member.userId}
      data-club-member={member.email ?? fullName(member)}
      title={
        <span className="flex flex-wrap items-center gap-2">
          {fullName(member)}
          <SupporterBadge show={badges.has(member.userId)} />
          {isMe(member) && (
            <span className="text-muted-foreground">{m.club_you()}</span>
          )}
          <Badge variant="secondary">{clubRoleLabel(member.role)}</Badge>
        </span>
      }
      description={member.email ?? undefined}
    >
      {followable(member) && member.follow === 'none' && (
        <Button
          variant="outline"
          size="sm"
          data-club-follow
          disabled={follow.isPending}
          onClick={() => setFollow(member, true)}
        >
          {m.club_follow()}
        </Button>
      )}
      {opensCalendar(member) && (
        <Button
          variant="outline"
          size="sm"
          className="hidden sm:inline-flex"
          asChild
        >
          <Link
            to={`${getPath(['dashboard', 'calendar'])}/${member.athleteId}`}
          >
            {m.view_calendar()}
          </Link>
        </Button>
      )}
      {(canManage(member) ||
        (followable(member) && member.follow === 'club') ||
        (role === 'OWNER' && isClubStaff(member.role) && !isMe(member))) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="max-md:w-11"
              aria-label={`${m.actions()} ${fullName(member)}`}
            >
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {canManage(member) &&
              rolesFor(member).map((next) => (
                <DropdownMenuItem
                  key={next}
                  onClick={() =>
                    updateMember.mutate(
                      { userId: member.userId, role: next },
                      {
                        onSuccess: () =>
                          toast.success(
                            m.club_role_changed({
                              name: fullName(member),
                              role: clubRoleLabel(next),
                            }),
                          ),
                        onError: failed,
                      },
                    )
                  }
                >
                  {m.club_make_role({ role: clubRoleLabel(next) })}
                </DropdownMenuItem>
              ))}
            {followable(member) && member.follow === 'club' && (
              <DropdownMenuItem
                data-club-unfollow
                onClick={() => setFollow(member, false)}
              >
                {m.club_unfollow()}
              </DropdownMenuItem>
            )}
            {role === 'OWNER' && isClubStaff(member.role) && (
              <DropdownMenuItem
                onClick={() => setPending({ kind: 'transfer', member })}
              >
                {m.club_transfer()}
              </DropdownMenuItem>
            )}
            {canManage(member) && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => setPending({ kind: 'remove', member })}
                >
                  {m.club_remove_member()}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </SettingsRow>
  );

  return (
    <div className="space-y-8" data-club-detail={club.name}>
      <div className="space-y-2 px-1">
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link to={clubsTab}>
            <ArrowLeft className="size-4" />
            {m.club_back_to_clubs()}
          </Link>
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xl font-semibold tracking-tight">{club.name}</h2>
          {role && <Badge variant="outline">{clubRoleLabel(role)}</Badge>}
        </div>
        {club.description && (
          <p className="text-sm text-muted-foreground">{club.description}</p>
        )}
      </div>
      {capacity && role && isClubStaff(role) && (
        <ClubCapacityLine capacity={capacity} />
      )}
      {full && role === 'OWNER' && awaitsPlan && (
        <p
          role="status"
          className="rounded-xl bg-muted px-4 py-3 text-sm text-pretty"
          data-club-plan-pending
        >
          {m.club_plan_pending()}
        </p>
      )}
      {full && capacity && role === 'OWNER' && !awaitsPlan && (
        <ClubLimitPanel
          clubId={clubId}
          capacity={capacity}
          clubName={club.name}
          billing={club.billing ?? null}
        />
      )}
      {blocked > 0 && (
        <p
          className="px-1 text-sm text-pretty text-muted-foreground"
          data-club-invitations-blocked
        >
          {blocked === 1
            ? m.club_invitations_blocked_one()
            : m.club_invitations_blocked_other({ count: blocked })}
        </p>
      )}
      {full && role && role !== 'OWNER' && isClubStaff(role) && (
        <p
          className="rounded-xl bg-muted px-4 py-3 text-sm text-pretty"
          data-club-closed
        >
          {m.club_closed_staff()}
        </p>
      )}

      {showsPlan && capacity && club.billing && (
        <SettingsSection title={m.club_plan_title()}>
          <SettingsPanel>
            <div className="px-4 py-3">
              <ClubPlanPanel
                clubId={clubId}
                clubName={club.name}
                capacity={capacity}
                billing={club.billing}
              />
            </div>
          </SettingsPanel>
        </SettingsSection>
      )}

      {/* Everyone's where nothing is sold; Organisation's where it is */}
      {role === 'OWNER' &&
        (capacity === null || capacity.plan === 'organisation') && (
          <SettingsSection title={m.club_export_title()}>
            <SettingsPanel>
              <div className="px-4 py-3">
                <ClubExportPanel clubId={clubId} />
              </div>
            </SettingsPanel>
          </SettingsSection>
        )}

      <SettingsSection
        title={m.club_staff_title()}
        description={
          role === 'ATHLETE' ? m.club_staff_athlete_description() : undefined
        }
      >
        <SettingsPanel>{staff.map(memberRow)}</SettingsPanel>
      </SettingsSection>

      {isClubStaff(role) && (
        <SettingsSection
          title={m.club_athletes_title({ count: athletes.length })}
          description={
            [
              role === 'ASSISTANT' && m.club_athletes_assistant_description(),
              capacity !== null && m.club_athletes_follow_description(),
            ]
              .filter(Boolean)
              .join(' ') || undefined
          }
        >
          {athletes.length === 0 ? (
            <SettingsEmpty>{m.club_no_athletes()}</SettingsEmpty>
          ) : (
            <SettingsPanel>{athletes.map(memberRow)}</SettingsPanel>
          )}
        </SettingsSection>
      )}

      {isClubStaff(role) && (
        <GroupsManager
          clubId={clubId}
          canManage={isClubCoach(role)}
          description={m.club_groups_description()}
          athletes={athletes
            .filter((member) => member.athleteId !== null)
            .map((member) => ({
              id: member.athleteId as number,
              name: fullName(member),
              detail: member.email ?? undefined,
            }))}
          assistants={staff
            .filter((member) => member.role === 'ASSISTANT')
            .map((member) => ({ id: member.userId, name: fullName(member) }))}
        />
      )}

      {isClubStaff(role) && (
        <ClubSessionsSection
          clubId={clubId}
          canManage={isClubCoach(role)}
          canCreate={isClubCoach(role)}
        />
      )}

      {isClubAdmin(role) && <ClubJoinLinksSection clubId={clubId} />}
      {isClubAdmin(role) && <ClubInvitationsSection clubId={clubId} />}

      <SettingsSection title={m.club_settings_title()}>
        <SettingsPanel>
          {isClubAdmin(role) && (
            <SettingsRow
              title={m.club_rename()}
              description={m.club_rename_description()}
            >
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPending({ kind: 'rename' })}
              >
                {m.rename()}
              </Button>
            </SettingsRow>
          )}
          {role === 'OWNER' ? (
            <SettingsRow
              title={m.club_delete()}
              description={m.club_delete_description()}
            >
              <Button
                variant="destructive"
                size="sm"
                onClick={() => setPending({ kind: 'delete' })}
              >
                {m.delete_()}
              </Button>
            </SettingsRow>
          ) : (
            <SettingsRow
              title={m.club_leave()}
              description={m.club_leave_description()}
            >
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPending({ kind: 'leave' })}
              >
                {m.club_leave()}
              </Button>
            </SettingsRow>
          )}
        </SettingsPanel>
      </SettingsSection>

      <NameDialog
        open={pending?.kind === 'rename'}
        onClose={close}
        title={m.club_rename()}
        label={m.club_name()}
        submitLabel={m.save()}
        maxLength={CLUB_NAME_MAX}
        defaultValue={club.name}
        isLoading={update.isPending}
        onSubmit={(name) =>
          update.mutate({ name }, { onSuccess: close, onError: failed })
        }
      />
      <PaywallDialog
        open={limitReached}
        onOpenChange={setLimitReached}
        reason="athlete-limit"
        analyticsSource="club_follow"
      />
      <ConfirmAction
        open={pending?.kind === 'remove'}
        onClose={close}
        title={m.club_remove_member()}
        message={m.club_remove_member_message({
          name: pending?.kind === 'remove' ? fullName(pending.member) : '',
        })}
        isLoading={removeMember.isPending}
        onConfirm={() =>
          pending?.kind === 'remove' &&
          removeMember.mutate(pending.member.userId, {
            onSuccess: close,
            onError: failed,
          })
        }
      />
      <ConfirmAction
        open={pending?.kind === 'transfer'}
        onClose={close}
        title={m.club_transfer()}
        message={m.club_transfer_message({
          name: pending?.kind === 'transfer' ? fullName(pending.member) : '',
        })}
        isLoading={transfer.isPending}
        onConfirm={() =>
          pending?.kind === 'transfer' &&
          transfer.mutate(pending.member.userId, {
            onSuccess: close,
            onError: failed,
          })
        }
      />
      <ConfirmAction
        open={pending?.kind === 'leave'}
        onClose={close}
        title={m.club_leave()}
        message={m.club_leave_message({ club: club.name })}
        isLoading={removeMember.isPending}
        onConfirm={() =>
          user &&
          removeMember.mutate(user.userId, {
            onSuccess: () => navigate(clubsTab, { replace: true }),
            onError: failed,
          })
        }
      />
      <ConfirmAction
        open={pending?.kind === 'delete'}
        onClose={close}
        title={m.club_delete()}
        message={m.club_delete_message({ club: club.name })}
        confirmText={m.delete_()}
        isLoading={deleteClub.isPending}
        onConfirm={() =>
          deleteClub.mutate(clubId, {
            onSuccess: () => navigate(clubsTab, { replace: true }),
            onError: failed,
          })
        }
      />
    </div>
  );
}
