type Path =
  | {
      root: string;
      [key: string]: Path | string;
    }
  | string;

type Paths = Record<string, Path>;

const ROOTS = {
  AUTH: '/auth',
  DASHBOARD: '/dashboard',
} as const;

export const paths: Paths = {
  page403: '/403',
  page404: '/404',
  page500: '/500',

  // AUTH
  auth: {
    root: ROOTS.AUTH,
    login: `${ROOTS.AUTH}/login`,
    createAccount: `${ROOTS.AUTH}/create-account`,
    oauth: `${ROOTS.AUTH}/callback/:provider`,
    passwordReset: `${ROOTS.AUTH}/password-reset`,
    passwordResetRequest: `${ROOTS.AUTH}/password-reset-request`,
    // Back from the instance's OpenID Connect provider
    sso: `${ROOTS.AUTH}/sso`,
  },

  // An AI agent asking for access (MCP)
  oauth: {
    root: '/oauth',
    authorize: '/oauth/authorize',
  },

  // A coach's shareable join link, opened signed in or out
  join: '/join/:token',
  // A club's join link (athletes or coaches), opened signed in or out
  clubJoin: '/club-join/:token',
  // A race another site offers to add, opened signed in or out
  addCompetition: '/add-competition',

  // DASHBOARD
  dashboard: {
    root: ROOTS.DASHBOARD,
    onboarding: `${ROOTS.DASHBOARD}/onboarding`,
    coach: `${ROOTS.DASHBOARD}/coach`,
    // A session's measurements for a whole squad
    coachMeasures: `${ROOTS.DASHBOARD}/coach/measures`,
    // The staff's weekly point, to print for Monday's meeting
    coachReport: `${ROOTS.DASHBOARD}/coach/report`,
    // One athlete's weeks of load and wellness, for their coach
    monitoring: {
      root: `${ROOTS.DASHBOARD}/monitoring`,
      athleteId: `${ROOTS.DASHBOARD}/monitoring/:athleteId`,
    },
    // The first tab of the app on a phone
    today: `${ROOTS.DASHBOARD}/today`,
    calendar: {
      root: `${ROOTS.DASHBOARD}/calendar`,
      athleteId: `${ROOTS.DASHBOARD}/calendar/:athleteId`,
    },
    summary: {
      root: `${ROOTS.DASHBOARD}/summary`,
      athleteId: `${ROOTS.DASHBOARD}/summary/:athleteId`,
    },
    statistics: {
      root: `${ROOTS.DASHBOARD}/statistics`,
      athleteId: `${ROOTS.DASHBOARD}/statistics/:athleteId`,
    },
    records: {
      root: `${ROOTS.DASHBOARD}/records`,
      athleteId: `${ROOTS.DASHBOARD}/records/:athleteId`,
    },
    metrics: {
      root: `${ROOTS.DASHBOARD}/metrics`,
      athleteId: `${ROOTS.DASHBOARD}/metrics/:athleteId`,
    },
    // A coach's questionnaires, and the answers of one athlete
    questionnaires: {
      root: `${ROOTS.DASHBOARD}/questionnaires`,
      create: `${ROOTS.DASHBOARD}/questionnaires/new`,
      athleteId: `${ROOTS.DASHBOARD}/questionnaires/:athleteId`,
      answers: `${ROOTS.DASHBOARD}/questionnaires/q/:questionnaireId`,
      edit: `${ROOTS.DASHBOARD}/questionnaires/q/:questionnaireId/edit`,
    },
    // What an athlete answered to their coaches' questionnaires
    'my-questionnaires': `${ROOTS.DASHBOARD}/my-questionnaires`,
    // A coach's private notes: all of them, or one athlete's
    notes: {
      root: `${ROOTS.DASHBOARD}/notes`,
      athleteId: `${ROOTS.DASHBOARD}/notes/:athleteId`,
    },
    // The library of training plans, and the plans applied to a calendar
    plans: `${ROOTS.DASHBOARD}/plans`,
    // The routes someone keeps to plan with, and a new one on the map
    routes: {
      root: `${ROOTS.DASHBOARD}/routes`,
      plan: `${ROOTS.DASHBOARD}/routes/plan`,
    },
    settings: {
      root: `${ROOTS.DASHBOARD}/settings`,
      athleteId: `${ROOTS.DASHBOARD}/settings/:athleteId`,
    },
    // One activity on its own page, to share or open from a link
    activity: {
      root: `${ROOTS.DASHBOARD}/activity`,
      eventId: `${ROOTS.DASHBOARD}/activity/:eventId`,
      // Two activities of the same athlete and sport side by side
      compare: `${ROOTS.DASHBOARD}/activity/:eventId/compare/:otherEventId`,
    },
    messages: `${ROOTS.DASHBOARD}/messages`,
    // Bring plans, library and metrics from another platform
    migration: `${ROOTS.DASHBOARD}/migration`,
    profile: `${ROOTS.DASHBOARD}/profile`,
  },
} as const;

/**
 * Get the path from the paths object
 * @example getPath(['auth', 'login']) -> '/auth/login'
 * @example getPath(['dashboard']) -> '/dashboard'
 * @example getPath(['dashboard', 'root']) -> '/dashboard'
 */
export const getPath = (parts: string[]): string => {
  const path = parts.reduce(
    (acc: Path, part) => (acc as Record<string, Path>)[part],
    paths as Path,
  );
  if (!path) {
    throw new Error(`Path not found: ${parts.join('/')}`);
  }
  return typeof path === 'string' ? path : path.root;
};

/** The list of the user's clubs, in the settings */
export const clubsPath = (): string =>
  `${getPath(['dashboard', 'settings'])}?tab=clubs`;

/** A club's page, in the settings */
export const clubPath = (clubId: number): string =>
  `${getPath(['dashboard', 'settings'])}?tab=clubs&club=${clubId}`;

/** The page a club's join link opens */
export const clubJoinPath = (token: string): string =>
  `/club-join/${encodeURIComponent(token)}`;

/** The page a coach's join link opens */
export const joinPath = (token: string): string =>
  `/join/${encodeURIComponent(token)}`;

/** The full-screen player of a planned session */
export const PLAYER_PATH = '/play/:eventId';
export const playerPath = (eventId: number): string => `/play/${eventId}`;

/** OpenAthlete World, the virtual riding world */
export const WORLD_PATH = '/world';
export const worldPath = (eventId?: number): string =>
  eventId ? `${WORLD_PATH}?event=${eventId}` : WORLD_PATH;

export const activityPath = (eventId: number): string =>
  `${getPath(['dashboard', 'activity'])}/${eventId}`;

/** Activity A against activity B, the differences reading A minus B */
export const activityComparePath = (eventId: number, otherEventId: number) =>
  `${activityPath(eventId)}/compare/${otherEventId}`;

/**
 * Extracts the last segment from a URL path
 * Removes any trailing slash before extracting the final path segment
 *
 * @param path - The URL path to process
 * @returns The last segment of the path
 * @example getPathEnd('/auth/jwt') // Returns 'jwt'
 * @example getPathEnd('/auth/jwt/') // Also returns 'jwt'
 */
export const getPathEnd = (path: string) =>
  path.replace(/\/$/, '').split('/').pop();

/**
 * Extracts a specified number of segments from the end of a URL path
 *
 * @param path - The URL path to process
 * @param N - The number of path segments to extract from the end
 * @returns The concatenated last N segments of the path
 * @example getLastNPaths('/auth/jwt/login', 2) // Returns 'jwt/login'
 * @example getLastNPaths('/api/users/profile/settings', 3) // Returns 'users/profile/settings'
 */
export const getLastNPaths = (path: string, N: number) =>
  path.split('/').slice(-N).join('/');

/** The answers to one of the coach's questionnaires, across athletes */
export const questionnaireAnswersPath = (questionnaireId: number): string =>
  `${ROOTS.DASHBOARD}/questionnaires/q/${questionnaireId}`;

/** The editor of one of the coach's questionnaires */
export const questionnaireEditPath = (questionnaireId: number): string =>
  `${ROOTS.DASHBOARD}/questionnaires/q/${questionnaireId}/edit`;
