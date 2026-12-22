import { useGetMeQuery, useUpdateAccountMutation } from '@/api/user';
import { userKeys } from '@/api/user/user.keys';
import { InviteCoachDialog } from '@/components/invite-coach-dialog/invite-coach.dialog';
import { Button } from '@/components/ui/button';
import { m } from '@/paraglide/messages';
import { shouldShowInviteCard } from '@/utils/invite';
import { useQueryClient } from '@tanstack/react-query';
import { Share2, UserPlus, X } from 'lucide-react';
import { useState } from 'react';

import { User } from '@openathlete/shared';

import { useInviteActions } from './use-invite-actions';

/**
 * Today's invitation to bring a coach or a training partner along: shown
 * until closed or used, then away for 30 days (shouldShowInviteCard).
 */
export function InviteCard() {
  const { onInviteCoach, sharePartner } = useInviteActions('today');
  const { data: me } = useGetMeQuery();
  const { mutate: updateAccount } = useUpdateAccountMutation();
  const queryClient = useQueryClient();
  const [coachDialogOpen, setCoachDialogOpen] = useState(false);

  const visible =
    !!me &&
    (!!onInviteCoach || !!sharePartner) &&
    shouldShowInviteCard(me.inviteCardDismissedAt, new Date());

  const dismiss = () => {
    queryClient.setQueryData<User>([userKeys.getMe], (old) =>
      old ? { ...old, inviteCardDismissedAt: new Date() } : old,
    );
    updateAccount({ inviteCardDismissed: true });
  };

  return (
    <>
      {visible && (
        <div data-invite-card className="rounded-2xl border bg-card p-4">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary">
              <UserPlus className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-medium">{m.invite_card_title()}</p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {m.invite_card_description()}
              </p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="-mt-2 -mr-2 size-11 shrink-0"
              aria-label={m.invite_card_dismiss()}
              onClick={dismiss}
            >
              <X />
            </Button>
          </div>
          <div className="mt-3 flex flex-col gap-2">
            {onInviteCoach && (
              <Button
                variant="secondary"
                className="h-11"
                onClick={() => {
                  onInviteCoach();
                  setCoachDialogOpen(true);
                  dismiss();
                }}
              >
                <UserPlus />
                {m.invite_coach_action()}
              </Button>
            )}
            {sharePartner && (
              <Button
                variant="secondary"
                className="h-11"
                onClick={async () => {
                  const outcome = await sharePartner();
                  if (outcome === 'shared' || outcome === 'copied') dismiss();
                }}
              >
                <Share2 />
                {m.invite_partner_action()}
              </Button>
            )}
          </div>
        </div>
      )}
      {/* Outside the card, which goes away as soon as it is used */}
      <InviteCoachDialog
        open={coachDialogOpen}
        onClose={() => setCoachDialogOpen(false)}
      />
    </>
  );
}
