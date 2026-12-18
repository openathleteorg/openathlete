import { athleteKeys } from '@/api/athlete/athlete.keys';
import { coachKeys } from '@/api/coach/coach.keys';
import { eventKeys } from '@/api/event/event.keys';
import { subscriptionKeys } from '@/api/subscription/subscription.keys';
import { useAuthContext } from '@/contexts/auth';
import {
  QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import {
  ClubJoinLinkKind,
  ClubPlanCheckoutDto,
  CreateAthleteGroupDto,
  CreateClubDto,
  CreateClubSessionDto,
  InviteToClubDto,
  OrganisationChangeDto,
  UpdateClubDto,
  UpdateClubJoinLinksDto,
} from '@openathlete/shared';

import { AthleteGroupAPI, ClubAPI } from './club.api';
import { athleteGroupKeys, clubKeys } from './club.keys';

/**
 * Who coaches whom follows the club's members, roles and groups: every list
 * of athletes and coaches may have changed.
 */
export const invalidateAfterClubChange = (queryClient: QueryClient) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: clubKeys.all }),
    queryClient.invalidateQueries({ queryKey: athleteGroupKeys.all }),
    queryClient.invalidateQueries({ queryKey: [athleteKeys.getMyCoaches] }),
    queryClient.invalidateQueries({
      queryKey: [athleteKeys.getCoachedAthletes],
    }),
    queryClient.invalidateQueries({ queryKey: coachKeys.all }),
  ]);

/** Changes that touch the club's access, then refresh everything it shows */
const useClubMutation = <TArgs, TResult>(
  mutationFn: (args: TArgs) => Promise<TResult>,
  { refreshUser = false }: { refreshUser?: boolean } = {},
) => {
  const queryClient = useQueryClient();
  const { initialize } = useAuthContext();
  return useMutation({
    mutationFn,
    onSuccess: async () => {
      // Creating or joining a club as staff makes a coach of the user
      if (refreshUser) await initialize();
      await invalidateAfterClubChange(queryClient);
    },
  });
};

export const useMyClubsQuery = ({
  enabled = true,
}: { enabled?: boolean } = {}) =>
  useQuery({
    queryKey: clubKeys.mine,
    queryFn: ClubAPI.listMine,
    enabled,
  });

export const useClubQuery = (clubId: number | null) =>
  useQuery({
    queryKey: clubKeys.detail(clubId ?? 0),
    queryFn: () => ClubAPI.get(clubId as number),
    enabled: clubId !== null,
    retry: false,
  });

export const useCreateClubMutation = () =>
  useClubMutation((body: CreateClubDto) => ClubAPI.create(body), {
    refreshUser: true,
  });

export const useUpdateClubMutation = (clubId: number) =>
  useClubMutation((body: UpdateClubDto) => ClubAPI.update(clubId, body));

export const useDeleteClubMutation = () =>
  useClubMutation((clubId: number) => ClubAPI.delete(clubId));

export const useUpdateClubMemberMutation = (clubId: number) =>
  useClubMutation(
    ({
      userId,
      role,
    }: {
      userId: number;
      role: 'ADMIN' | 'COACH' | 'ASSISTANT' | 'ATHLETE';
    }) => ClubAPI.updateMember(clubId, userId, { role }),
  );

/**
 * Follows or stops following an athlete of the club. The coach's count of
 * athletes, and perhaps their trial, change with it.
 */
export const useClubFollowMutation = (clubId: number) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      athleteId,
      follow,
    }: {
      athleteId: number;
      follow: boolean;
    }) =>
      follow
        ? ClubAPI.follow(clubId, athleteId)
        : ClubAPI.unfollow(clubId, athleteId),
    onSuccess: async () => {
      await Promise.all([
        invalidateAfterClubChange(queryClient),
        queryClient.invalidateQueries({ queryKey: subscriptionKeys.all }),
      ]);
    },
  });
};

export const useRemoveClubMemberMutation = (clubId: number) =>
  useClubMutation((userId: number) => ClubAPI.removeMember(clubId, userId));

export const useTransferClubMutation = (clubId: number) =>
  useClubMutation((userId: number) => ClubAPI.transfer(clubId, userId));

/** The payment page of the Club plan; the app then leaves for Stripe */
export const useClubPlanCheckoutMutation = (clubId: number) =>
  useMutation({
    mutationFn: (body: ClubPlanCheckoutDto) =>
      ClubAPI.planCheckout(clubId, body),
  });

export const useClubPlanPortalMutation = (clubId: number) =>
  useMutation({
    mutationFn: (returnUrl: string) =>
      ClubAPI.planPortal(clubId, { returnUrl }),
  });

export const useCancelClubPlanMutation = (clubId: number) =>
  useClubMutation(() => ClubAPI.cancelPlan(clubId));

export const useResumeClubPlanMutation = (clubId: number) =>
  useClubMutation(() => ClubAPI.resumePlan(clubId));

export const useChangeOrganisationMutation = (clubId: number) =>
  useClubMutation((body: OrganisationChangeDto) =>
    ClubAPI.changeOrganisation(clubId, body),
  );

export const useClubJoinLinksQuery = (clubId: number, enabled: boolean) =>
  useQuery({
    queryKey: clubKeys.joinLinks(clubId),
    queryFn: () => ClubAPI.getJoinLinks(clubId),
    enabled,
    staleTime: Infinity,
  });

export const useRotateClubJoinLinkMutation = (clubId: number) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (kind: ClubJoinLinkKind) =>
      ClubAPI.rotateJoinLink(clubId, kind),
    onSuccess: (links) =>
      queryClient.setQueryData(clubKeys.joinLinks(clubId), links),
  });
};

export const useUpdateClubJoinLinksMutation = (clubId: number) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateClubJoinLinksDto) =>
      ClubAPI.updateJoinLinks(clubId, body),
    onSuccess: (links) =>
      queryClient.setQueryData(clubKeys.joinLinks(clubId), links),
  });
};

export const useClubInvitationsQuery = (clubId: number, enabled: boolean) =>
  useQuery({
    queryKey: clubKeys.invitations(clubId),
    queryFn: () => ClubAPI.getInvitations(clubId),
    enabled,
  });

export const useInviteToClubMutation = (clubId: number) =>
  useClubMutation((body: InviteToClubDto) => ClubAPI.invite(clubId, body));

export const useResendClubInvitationMutation = (clubId: number) =>
  useClubMutation((id: number) => ClubAPI.resendInvitation(clubId, id));

export const useRevokeClubInvitationMutation = (clubId: number) =>
  useClubMutation((id: number) => ClubAPI.revokeInvitation(clubId, id));

export const useClubSessionsQuery = (clubId: number, enabled: boolean) =>
  useQuery({
    queryKey: clubKeys.sessions(clubId),
    queryFn: () => ClubAPI.getSessions(clubId),
    enabled,
  });

/** Club sessions land in calendars: those refresh too */
const useClubSessionMutation = <TArgs, TResult>(
  mutationFn: (args: TArgs) => Promise<TResult>,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: clubKeys.all });
      queryClient.invalidateQueries({ queryKey: [eventKeys.getMyEvents] });
    },
  });
};

export const useSaveClubSessionMutation = (clubId: number) =>
  useClubSessionMutation(
    ({ id, body }: { id?: number; body: CreateClubSessionDto }) =>
      id
        ? ClubAPI.updateSession(clubId, id, body)
        : ClubAPI.createSession(clubId, body),
  );

export const useDeleteClubSessionMutation = (clubId: number) =>
  useClubSessionMutation((id: number) => ClubAPI.deleteSession(clubId, id));

export const useCancelClubSessionOccurrenceMutation = (clubId: number) =>
  useClubSessionMutation(({ id, date }: { id: number; date: string }) =>
    ClubAPI.cancelSessionOccurrence(clubId, id, date),
  );

export const useClubSessionForEventQuery = (eventId: number | null) =>
  useQuery({
    queryKey: clubKeys.sessionForEvent(eventId ?? 0),
    queryFn: () => ClubAPI.getSessionForEvent(eventId as number),
    enabled: eventId !== null,
    retry: false,
  });

export const useAnswerClubSessionMutation = (eventId: number) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (going: boolean) => ClubAPI.answerSession(eventId, going),
    onSuccess: (answer) =>
      queryClient.setQueryData(clubKeys.sessionForEvent(eventId), answer),
  });
};

export const useClubJoinInfoQuery = (token: string | undefined) =>
  useQuery({
    queryKey: clubKeys.joinInfo(token ?? ''),
    queryFn: () => ClubAPI.getJoinInfo(token as string),
    enabled: !!token,
    retry: false,
  });

export const useAcceptClubJoinMutation = () =>
  useClubMutation((token: string) => ClubAPI.acceptJoin(token), {
    refreshUser: true,
  });

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

/** A club's groups, or the coach's own when clubId is null */
export const useAthleteGroupsQuery = (
  clubId: number | null,
  { enabled = true }: { enabled?: boolean } = {},
) =>
  useQuery({
    queryKey: athleteGroupKeys.list(clubId),
    queryFn: () => AthleteGroupAPI.list(clubId ?? undefined),
    enabled,
  });

export const useCreateAthleteGroupMutation = () =>
  useClubMutation((body: CreateAthleteGroupDto) =>
    AthleteGroupAPI.create(body),
  );

export const useRenameAthleteGroupMutation = () =>
  useClubMutation(({ groupId, name }: { groupId: number; name: string }) =>
    AthleteGroupAPI.rename(groupId, name),
  );

export const useDeleteAthleteGroupMutation = () =>
  useClubMutation((groupId: number) => AthleteGroupAPI.delete(groupId));

export const useAddGroupAthletesMutation = () =>
  useClubMutation(
    ({ groupId, athleteIds }: { groupId: number; athleteIds: number[] }) =>
      AthleteGroupAPI.addAthletes(groupId, athleteIds),
  );

export const useRemoveGroupAthleteMutation = () =>
  useClubMutation(
    ({ groupId, athleteId }: { groupId: number; athleteId: number }) =>
      AthleteGroupAPI.removeAthlete(groupId, athleteId),
  );

export const useSetGroupStaffMutation = () =>
  useClubMutation(
    ({ groupId, userIds }: { groupId: number; userIds: number[] }) =>
      AthleteGroupAPI.setStaff(groupId, userIds),
  );
