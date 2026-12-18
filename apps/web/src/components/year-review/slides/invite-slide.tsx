import { m } from '@/paraglide/messages';
import { Share2, UserPlus, Users } from 'lucide-react';

import { after } from '../story/after';
import { Slide, Title } from '../story/slide';
import { SlideProps } from './types';

/**
 * Near the end: next year is better with company. Shown only when there is
 * someone to invite (see useInviteActions).
 */
export function InviteSlide({
  review,
  onInviteCoach,
  onInvitePartner,
}: SlideProps & {
  onInviteCoach?: () => void;
  onInvitePartner?: () => void;
}) {
  return (
    <Slide>
      <Users className="yr-support-mark yr-reveal" aria-hidden />
      <Title delay={150}>
        {m.year_review_invite_title({ nextYear: review.year + 1 })}
      </Title>
      <p className="yr-lead yr-reveal" style={after(400)}>
        {m.year_review_invite_body()}
      </p>
      <div className="yr-actions yr-reveal" style={after(700)}>
        {onInvitePartner && (
          <button
            type="button"
            className="yr-button"
            data-variant="primary"
            onClick={onInvitePartner}
          >
            <Share2 />
            {m.invite_partner_action()}
          </button>
        )}
        {onInviteCoach && (
          <button
            type="button"
            className="yr-button"
            data-variant={onInvitePartner ? 'ghost' : 'primary'}
            onClick={onInviteCoach}
          >
            <UserPlus />
            {m.invite_coach_action()}
          </button>
        )}
      </div>
    </Slide>
  );
}
