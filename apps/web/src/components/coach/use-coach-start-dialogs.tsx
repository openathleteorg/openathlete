import { useInviteAthleteMutation } from '@/api/athlete';
import { MigrationHelpDialog } from '@/components/coach/migration-help-request';
import { InviteAthleteDialog } from '@/components/invite-athlete-dialog/invite-athlete.dialog';
import { PaywallDialog } from '@/components/paywall';
import { m } from '@/paraglide/messages';
import { useState } from 'react';
import { toast } from 'sonner';

import { CoachCurrentTool } from '@openathlete/shared';

/**
 * The invitation (join link and addresses) and the help form, opened from
 * the cards and the list. One instance per dashboard.
 */
export function useCoachStartDialogs(currentTool: CoachCurrentTool | null) {
  const [open, setOpen] = useState<'invite' | 'help' | 'paywall' | null>(null);
  const invite = useInviteAthleteMutation({
    onSuccess: () => {
      setOpen(null);
      toast.success(m.athlete_invited_successfully());
    },
  });
  const dialogs = (
    <>
      <InviteAthleteDialog
        open={open === 'invite'}
        onClose={() => setOpen(null)}
        onInvite={(email) => invite.mutate({ email })}
        isLoading={invite.isPending}
        onLimitReached={() => setOpen('paywall')}
        withJoinLink
      />
      <MigrationHelpDialog
        open={open === 'help'}
        onClose={() => setOpen(null)}
        defaultTool={currentTool}
        source="coach_dashboard"
      />
      <PaywallDialog
        open={open === 'paywall'}
        onOpenChange={(next) => setOpen(next ? 'paywall' : null)}
        reason="athlete-limit"
        analyticsSource="coach_getting_started"
      />
    </>
  );
  return {
    dialogs,
    openInvite: () => setOpen('invite'),
    openHelp: () => setOpen('help'),
  };
}
