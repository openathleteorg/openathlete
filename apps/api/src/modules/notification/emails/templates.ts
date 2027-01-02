import { EmailId, EmailLanguage, EmailPropsFromId } from '@openathlete/shared';

import { RenderedEmail } from './core/layout';
import { buildAiAccessRequestEmail } from './templates/ai-access-request.template';
import { buildAthleteInvitationExistingEmail } from './templates/athlete-invitation-existing.template';
import { buildAthleteInvitationEmail } from './templates/athlete-invitation.template';
import { buildAthleteJoinedEmail } from './templates/athlete-joined.template';
import { buildAthleteWaitingEmail } from './templates/athlete-waiting.template';
import { buildClubInvitationEmail } from './templates/club-invitation.template';
import { buildCoachInvitationExistingEmail } from './templates/coach-invitation-existing.template';
import { buildCoachInvitationNewEmail } from './templates/coach-invitation-new.template';
import { buildCoachSearchRequestEmail } from './templates/coach-search-request.template';
import { buildCoachSignupNotificationEmail } from './templates/coach-signup-notification.template';
import { buildConnectReminderEmail } from './templates/lifecycle/connect-reminder.template';
import { buildMigrationHelpRequestEmail } from './templates/migration-help-request.template';
import { buildMigrationReviewTeamEmail } from './templates/migration-review-team.template';
import { buildMigrationReviewEmail } from './templates/migration-review.template';
import { buildOrganisationQuoteRequestEmail } from './templates/organisation-quote-request.template';
import { buildPasswordResetEmail } from './templates/password-reset.template';
import { buildSignupNotificationEmail } from './templates/signup-notification.template';
import { buildSubscriptionConfirmationEmail } from './templates/subscription-confirmation.template';
import { buildWelcomeEmail } from './templates/welcome.template';

export const emailTemplates: {
  [K in EmailId]: (
    props: EmailPropsFromId<K> & { language?: EmailLanguage },
  ) => RenderedEmail;
} = {
  'password-reset': buildPasswordResetEmail,
  welcome: buildWelcomeEmail,
  'subscription-confirmation': buildSubscriptionConfirmationEmail,
  'athlete-invitation': buildAthleteInvitationEmail,
  'athlete-invitation-existing': buildAthleteInvitationExistingEmail,
  'coach-invitation-new': buildCoachInvitationNewEmail,
  'coach-invitation-existing': buildCoachInvitationExistingEmail,
  'ai-access-request': buildAiAccessRequestEmail,
  'athlete-waiting': buildAthleteWaitingEmail,
  'athlete-joined': buildAthleteJoinedEmail,
  // The lifecycle reminder, signed by the coach who sends it by hand
  'connect-nudge': ({ coachName, name, url, language }) =>
    buildConnectReminderEmail({
      language: language ?? 'FR',
      name,
      signature: coachName,
      coachName,
      connectionsUrl: url,
      footer: { kind: 'account' },
    }),
  'signup-notification': buildSignupNotificationEmail,
  'club-invitation': buildClubInvitationEmail,
  'coach-search-request': buildCoachSearchRequestEmail,
  'migration-help-request': buildMigrationHelpRequestEmail,
  'organisation-quote-request': buildOrganisationQuoteRequestEmail,
  'coach-signup-notification': buildCoachSignupNotificationEmail,
  'migration-review': buildMigrationReviewEmail,
  'migration-review-team': buildMigrationReviewTeamEmail,
};
