import type { ConnectorProvider } from '../../../entities';

/**
 * What this instance offers, for the app to hide what is not configured.
 * Public: the sign-in page needs it before anyone is signed in.
 */
export interface InstanceInfoDto {
  /** Sign-in with Google (Firebase) is configured on the API */
  googleSignIn: boolean;
  /** Emails can be sent: password reset links, invitations, digests */
  email: boolean;
  /**
   * The onboarding tips, monthly recap and news emails go out (email plus
   * EMAIL_SIGNATURE): the app offers their settings
   */
  personalEmails: boolean;
  /** Connectors users can connect */
  providers: ConnectorProvider[];
  /** Per-user Garmin Personal API key setup; does not require shared OAuth credentials. */
  garminPersonalApi: boolean;
  /**
   * Who can create an account now: SIGNUP_MODE, except that an instance
   * without any account is open, for its administrator
   */
  signup: 'open' | 'invite' | 'closed';
  /** Sign-in through the instance's OpenID Connect provider, and its name */
  oidc: { name: string } | null;
  /** Images can be added to notes and messages (S3 storage configured) */
  images: boolean;
  /**
   * The API takes Apple Health workouts and daily values from the iOS app.
   * Older instances lack the endpoints, so the app hides the connection.
   */
  appleHealth: boolean;
  /**
   * Athletes can tell the hosted instance they are looking for a coach
   * (COACH_SEARCH_NOTIFY_EMAIL is set)
   */
  coachSearch: boolean;
  /**
   * Coaches can ask the hosted team to move their team over with them
   * (MIGRATION_HELP_NOTIFY_EMAIL is set)
   */
  migrationHelp: boolean;
}
