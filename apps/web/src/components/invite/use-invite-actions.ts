import { useGetMyCoachesQuery } from '@/api/athlete';
import { useGetMeQuery, useReferralCodeQuery } from '@/api/user';
import { m } from '@/paraglide/messages';
import { AnalyticsEvent } from '@/utils/analytics-events';
import {
  partnerInviteUrl,
  partnerInviteWebsite,
  shareLink,
} from '@/utils/invite';
import { usePostHog } from 'posthog-js/react';
import { toast } from 'sonner';

export type InviteSource = 'today' | 'year_review';

/**
 * The two invitations: the athlete's coach, while they have none, and a
 * training partner, only where a website can welcome them (see
 * partnerInviteWebsite). Either can be missing; the caller hides the rest.
 */
export function useInviteActions(source: InviteSource) {
  const posthog = usePostHog();
  const { data: me } = useGetMeQuery();
  const isAthlete = me?.roles.includes('ATHLETE') ?? false;
  const { data: coaches } = useGetMyCoachesQuery();
  const website = partnerInviteWebsite();
  const { data: referral } = useReferralCodeQuery({
    enabled: !!website && !!me,
  });

  const canInviteCoach = isAthlete && coaches !== undefined && !coaches.length;
  const onInviteCoach = canInviteCoach
    ? () => posthog?.capture(AnalyticsEvent.invite_coach_clicked, { source })
    : undefined;

  const sharePartner =
    website && referral
      ? async () => {
          const outcome = await shareLink({
            title: m.invite_partner_share_title(),
            text: m.invite_partner_share_text(),
            url: partnerInviteUrl(website, referral.code),
          });
          if (outcome === 'copied') toast.success(m.invite_partner_copied());
          if (outcome === 'failed') toast.error(m.invite_partner_failed());
          if (outcome === 'shared' || outcome === 'copied') {
            posthog?.capture(AnalyticsEvent.invite_partner_shared, {
              source,
              method: outcome,
            });
          }
          return outcome;
        }
      : undefined;

  return { onInviteCoach, sharePartner };
}
