import {
  TemporaryAuthError,
  getAccessToken,
  refreshFailedTemporarily,
} from '@/utils/auth';
import { QueryClient } from '@tanstack/react-query';
import axios, { isAxiosError } from 'axios';

import { ConnectorProvider, Event } from '@openathlete/shared';

import { getApiBaseUrl } from './capacitor';
import { ACCESS_TOKEN, REFRESH_TOKEN, setItem } from './local-storage';

export const routes = {
  auth: {
    login: '/auth/login',
    firebaseLogin: '/auth/firebase',
    oidc: '/auth/oidc',
    oidcExchange: '/auth/oidc/exchange',
    refreshToken: '/auth/refresh-token',
    verifyInvitation: '/auth/invitation',
  },
  user: {
    getMe: '/user/me',
    createAccount: '/user',
    updateAccount: '/user',
    deleteAccount: '/user',
    analyticsConsent: '/user/me/analytics-consent',
    signupAttribution: '/user/me/signup-attribution',
    referralCode: '/user/me/referral-code',
    exportData: '/user/me/export',
    originalFiles: '/user/me/export/original-files',
    originalFilesSummary: '/user/me/export/original-files/summary',
    updateLanguage: '/user/language',
    passwordReset: '/user/password-reset',
    passwordResetRequest: '/user/password-reset/request',
    completeOnboarding: '/user/complete-onboarding',
    updatePushToken: '/user/push-token',
  },
  emails: {
    unsubscribe: '/emails/unsubscribe',
    resubscribe: '/emails/resubscribe',
  },
  activityImport: {
    fit: '/activity-import/fit',
    gpx: '/activity-import/gpx',
    tcx: '/activity-import/tcx',
    appleHealth: '/activity-import/apple-health',
    removeDuplicates: '/activity-duplicates/removal',
  },
  event: {
    create: '/event',
    update: (eventId: Event['eventId']) => `/event/${eventId}`,
    duplicate: (eventId: Event['eventId']) => `/event/${eventId}/duplicate`,
    copyEvents: '/event/bulk/copy',
    repeatEvent: (eventId: Event['eventId']) => `/event/${eventId}/repeat`,
    eventSeries: (eventId: Event['eventId']) => `/event/${eventId}/series`,
    moveEvents: '/event/bulk/move',
    planForAthletes: '/event/plan-for-athletes',
    planForAthletesPreview: '/event/plan-for-athletes/preview',
    batch: (batchId: string) => `/event/batch/${encodeURIComponent(batchId)}`,
    getMyEvents: '/event',
    season: '/event/season',
    getUpcomingCompetitions: '/event/upcoming-competitions',
    competitionByRef: '/event/competition-by-ref',
    search: '/event/search',
    getEvent: (eventId: Event['eventId']) => `/event/${eventId}`,
    getEventStream: (eventId: Event['eventId']) => `/event/${eventId}/stream`,
    getEventGpx: (eventId: Event['eventId']) => `/event/${eventId}/gpx`,
    getEventFit: (eventId: Event['eventId']) => `/event/${eventId}/fit`,
    getEventOriginalFile: (eventId: Event['eventId']) =>
      `/event/${eventId}/original-file`,
    activityCorrections: (eventId: Event['eventId']) =>
      `/event/${eventId}/activity/corrections`,
    getEventWeather: (eventId: Event['eventId']) => `/event/${eventId}/weather`,
    getEventNormalization: (eventId: Event['eventId']) =>
      `/event/${eventId}/normalization`,
    deleteEvent: (eventId: Event['eventId']) => `/event/${eventId}`,
    setRelatedActivity: (
      eventId: Event['eventId'],
      activityId: Event['eventId'],
    ) => `/event/${eventId}/related-activity/${activityId}`,
    unsetRelatedActivity: (eventId: Event['eventId']) =>
      `/event/${eventId}/related-activity`,
    route: (eventId: Event['eventId']) => `/event/${eventId}/route`,
    routeGpx: (eventId: Event['eventId']) => `/event/${eventId}/route/gpx`,
    routeCandidates: (eventId: Event['eventId']) =>
      `/event/${eventId}/route/candidates`,
    sessionDone: (eventId: Event['eventId']) => `/event/${eventId}/done`,
    getMyIcalCalendarSecret: '/event/ical/secret',
    getUnvalidatedSessions: (
      athleteId: number,
      startDate?: string,
      endDate?: string,
    ) =>
      `/event/unvalidated/${athleteId}${
        startDate && endDate ? `?startDate=${startDate}&endDate=${endDate}` : ''
      }`,
    getActivityFeedbackQuestions: (eventId: Event['eventId']) =>
      `/event/${eventId}/activity/feedback-questions`,
    submitQuestionAnswer: (eventId: Event['eventId'], questionId: number) =>
      `/event/${eventId}/activity/feedback-questions/${questionId}/answer`,
    skipFeedback: (eventId: Event['eventId']) =>
      `/event/${eventId}/activity/feedback/skip`,
    unskipFeedback: (eventId: Event['eventId']) =>
      `/event/${eventId}/activity/feedback/unskip`,
    transcribeAudio: '/activity-feedback/transcribe',
  },
  eventTemplate: {
    getMyTemplates: '/event-template',
    create: '/event-template',
    update: (eventTemplateId: number) => `/event-template/${eventTemplateId}`,
    use: (eventTemplateId: number) => `/event-template/${eventTemplateId}/use`,
    delete: (eventTemplateId: Event['eventId']) =>
      `/event-template/${eventTemplateId}`,
  },
  eventTemplateFolder: {
    getMyFolders: '/event-template-folder',
    create: '/event-template-folder',
    update: (folderId: number) => `/event-template-folder/${folderId}`,
    delete: (folderId: number) => `/event-template-folder/${folderId}`,
  },
  instance: {
    getInstanceInfo: '/instance',
  },
  coachSearch: '/coach-search',
  record: {
    getRecords: '/record',
    getRecordSports: '/record/sports',
    getModeledMetrics: '/record/modeled-metrics',
    getRunningEconomy: '/record/running-economy',
    getRecordHistory: '/record/history',
    getRecordEfforts: '/record/efforts',
    getRecordExclusions: '/record/exclusions',
    createRecordExclusion: '/record/exclusions',
    deleteRecordExclusion: (recordExclusionId: number) =>
      `/record/exclusions/${recordExclusionId}`,
  },
  equipment: {
    getMyEquipment: '/equipment',
    createEquipment: '/equipment',
    updateEquipment: (equipmentId: number) => `/equipment/${equipmentId}`,
    deleteEquipment: (equipmentId: number) => `/equipment/${equipmentId}`,
  },
  exercise: {
    custom: '/exercise/custom',
    customOne: (id: number) => `/exercise/custom/${id}`,
    completeStrengthSession: (eventId: number) =>
      `/event/${eventId}/strength-session`,
  },
  workoutBlock: {
    all: '/workout-block',
    one: (id: number) => `/workout-block/${id}`,
  },
  coachRoute: {
    all: '/coach-route',
    one: (id: number) => `/coach-route/${id}`,
    gpx: '/coach-route/gpx',
    run: '/coach-route/run',
    runs: '/coach-route/runs',
  },
  files: {
    uploadImage: '/files/images',
    get: (fileId: string) => `/files/${fileId}`,
  },
  trainingPlan: {
    templates: '/training-plans',
    template: (templateId: number) => `/training-plans/${templateId}`,
    fromCalendar: '/training-plans/from-calendar',
    import: '/training-plans/import',
    export: (templateId: number) => `/training-plans/${templateId}/export`,
    previewApply: (templateId: number) =>
      `/training-plans/${templateId}/apply/preview`,
    apply: (templateId: number) => `/training-plans/${templateId}/apply`,
    applyJob: (jobId: string) => `/training-plans/apply-jobs/${jobId}`,
    applied: '/training-plans/applied',
    appliedPlan: (trainingPlanId: number) =>
      `/training-plans/applied/${trainingPlanId}`,
    shiftApplied: (trainingPlanId: number) =>
      `/training-plans/applied/${trainingPlanId}/shift`,
  },
  questionnaire: {
    list: '/questionnaires',
    create: '/questionnaires',
    pending: '/questionnaires/pending',
    responses: '/questionnaires/responses',
    get: (questionnaireId: number) => `/questionnaires/${questionnaireId}`,
    update: (questionnaireId: number) => `/questionnaires/${questionnaireId}`,
    remove: (questionnaireId: number) => `/questionnaires/${questionnaireId}`,
    archive: (questionnaireId: number) =>
      `/questionnaires/${questionnaireId}/archive`,
    restore: (questionnaireId: number) =>
      `/questionnaires/${questionnaireId}/restore`,
    ofEvent: (eventId: number) => `/questionnaires/events/${eventId}`,
    answers: (eventId: number) => `/questionnaires/events/${eventId}/answers`,
  },
  coachNote: {
    notebook: '/coach-notes/notebook',
    list: '/coach-notes',
    create: '/coach-notes',
    update: (coachNoteId: number) => `/coach-notes/${coachNoteId}`,
    delete: (coachNoteId: number) => `/coach-notes/${coachNoteId}`,
  },
  world: {
    progress: '/world/progress',
    start: '/world/progress/start',
    name: '/world/name',
    sparks: '/world/sparks',
    leaderboards: '/world/leaderboards',
    efforts: '/world/efforts',
    badges: '/world/badges',
    purchase: '/world/shop/purchase',
    strava: '/world/strava',
  },
  metric: {
    getMetrics: '/metric',
    getLatestMetrics: '/metric/latest',
    getRecentlyUpdatedMetrics: '/metric/recently-updated',
    heartRateSuggestion: '/metric/heart-rate-suggestion',
    getMetricHistory: (type: string) => `/metric/history/${type}`,
    calculateMetric: (type: string) => `/metric/calculate/${type}`,
    createMetric: '/metric',
    importAppleHealth: '/metric/apple-health',
    sleepNight: '/sleep-night',
    updateMetric: (metricId: number) => `/metric/${metricId}`,
    deleteMetric: (metricId: number) => `/metric/${metricId}`,
  },
  injury: {
    getInjuries: '/injury',
    create: '/injury',
    update: (athleteInjuryId: number) => `/injury/${athleteInjuryId}`,
    delete: (athleteInjuryId: number) => `/injury/${athleteInjuryId}`,
  },
  provider: {
    getOAuthUri: (provider: ConnectorProvider) =>
      `/provider/${provider.toLowerCase()}/uri`,
    setOAuthToken: (provider: ConnectorProvider) =>
      `/provider/${provider.toLowerCase()}/token`,
    disconnect: (provider: ConnectorProvider) =>
      `/provider/${provider.toLowerCase()}/disconnect`,
    getConnected: '/provider/connected',
    updatePreferences: (provider: ConnectorProvider) =>
      `/provider/${provider.toLowerCase()}/preferences`,
    importAllActivities: (provider: ConnectorProvider) =>
      `/provider/${provider.toLowerCase()}/import-all`,
    activityDescriptionPreview: '/provider/strava/activity-description/preview',
  },
  athlete: {
    getMyAthlete: '/athlete/me',
    getCoachedAthletes: '/athlete/coached',
    getCoaches: '/athlete/coaches',
    getGarminData: '/athlete/garmin-data',
    inviteCoach: '/athlete/invite/coach',
    inviteAthlete: '/athlete/invite/athlete',
    inviteAthletes: '/athlete/invite/athletes',
    removeAthlete: (athleteId: number) => `/athlete/${athleteId}`,
    removeCoach: (coachId: number) => `/athlete/coach/${coachId}`,
    getAthleteSettings: (athleteId: number) => `/athlete/${athleteId}/settings`,
    updateAthleteSettings: (athleteId: number) =>
      `/athlete/${athleteId}/settings`,
    getPendingInvitations: '/athlete/invitations/pending',
    getSentAthleteInvitations: '/athlete/invitations/athletes/sent',
    cancelAthleteInvitation: (invitationId: number) =>
      `/athlete/invitations/athletes/${invitationId}`,
    resendAthleteInvitation: (invitationId: number) =>
      `/athlete/invitations/athletes/${invitationId}/resend`,
    getSentCoachInvitations: '/athlete/invitations/coaches/sent',
    cancelCoachInvitation: (invitationId: number) =>
      `/athlete/invitations/coaches/${invitationId}`,
    acceptInvitation: (invitationId: number) =>
      `/athlete/invitations/${invitationId}/accept`,
    rejectInvitation: (invitationId: number) =>
      `/athlete/invitations/${invitationId}/reject`,
  },
  statistics: {
    filters: '/statistics/filters',
    overview: '/statistics/overview',
    volume: '/statistics/volume',
    days: '/statistics/days',
    recovery: '/statistics/recovery',
    terrain: '/statistics/terrain',
    cardiacCost: '/statistics/cardiac-cost',
    efficiency: '/statistics/efficiency',
    tiles: '/statistics/tiles',
    heatmap: '/statistics/heatmap',
    durability: '/statistics/durability',
    longRuns: '/statistics/long-runs',
    intensity: '/statistics/intensity',
    trends: '/statistics/trends',
    load: '/statistics/load',
  },
  yearReview: '/year-review',
  bulkMeasures: {
    save: '/metric/bulk',
    undo: (batchId: number) => `/metric/bulk/${batchId}/undo`,
    latest: '/metric/bulk/latest',
  },
  customMetric: {
    list: '/coach/custom-metrics',
    one: (customMetricId: number) => `/coach/custom-metrics/${customMetricId}`,
    value: (customMetricId: number, athleteId: number) =>
      `/coach/custom-metrics/${customMetricId}/athletes/${athleteId}/values`,
    own: '/athlete/custom-metrics',
    ownValue: (customMetricId: number) =>
      `/athlete/custom-metrics/${customMetricId}/values`,
    ownValueOn: (customMetricId: number, date: string) =>
      `/athlete/custom-metrics/${customMetricId}/values/${date}`,
  },
  coach: {
    dashboard: (start?: string, end?: string, compare?: boolean) => {
      const params = new URLSearchParams();
      if (start && end) {
        params.set('start', start);
        params.set('end', end);
      }
      if (compare) params.set('compare', 'previous');
      const query = params.toString();
      return `/coach/dashboard${query ? `?${query}` : ''}`;
    },
    thresholds: '/coach/thresholds',
    threshold: (id: number) => `/coach/thresholds/${id}`,
    calendarExport: (athleteId: number) =>
      `/coach/athletes/${athleteId}/calendar-export`,
    demoAthlete: '/coach/demo-athlete',
    connectReminder: (athleteId: number) =>
      `/coach/athletes/${athleteId}/connect-reminder`,
    aiAccess: '/coach/ai-access',
    aiAccessRequest: (athleteId: number) =>
      `/coach/ai-access/${athleteId}/request`,
    gettingStarted: '/coach/getting-started',
    gettingStartedSkip: '/coach/getting-started/skip',
    staffReport: (week?: string) =>
      week ? `/coach/report?week=${week}` : '/coach/report',
    monitoring: (athleteId: number, from: string, to: string) =>
      `/coach/athletes/${athleteId}/monitoring?from=${from}&to=${to}`,
    acknowledgeReadiness: (athleteId: number) =>
      `/coach/athletes/${athleteId}/monitoring/acknowledge`,
    getPendingInvitations: '/coach/invitations/pending',
    confirmInvitationEmail: '/coach/invitations/confirm-email',
    acceptInvitation: (invitationId: number) =>
      `/coach/invitations/${invitationId}/accept`,
    rejectInvitation: (invitationId: number) =>
      `/coach/invitations/${invitationId}/reject`,
  },
  club: {
    list: '/club',
    create: '/club',
    get: (clubId: number) => `/club/${clubId}`,
    update: (clubId: number) => `/club/${clubId}`,
    delete: (clubId: number) => `/club/${clubId}`,
    member: (clubId: number, userId: number) =>
      `/club/${clubId}/members/${userId}`,
    follow: (clubId: number, athleteId: number) =>
      `/club/${clubId}/athletes/${athleteId}/follow`,
    transfer: (clubId: number) => `/club/${clubId}/transfer`,
    planCheckout: (clubId: number) => `/club/${clubId}/subscription/checkout`,
    planPortal: (clubId: number) => `/club/${clubId}/subscription/portal`,
    planCancel: (clubId: number) => `/club/${clubId}/subscription/cancel`,
    planResume: (clubId: number) => `/club/${clubId}/subscription/resume`,
    organisation: (clubId: number) =>
      `/club/${clubId}/subscription/organisation`,
    export: (clubId: number) => `/club/${clubId}/export`,
    joinLinks: (clubId: number) => `/club/${clubId}/join-links`,
    rotateJoinLink: (clubId: number) => `/club/${clubId}/join-links/rotate`,
    invitations: (clubId: number) => `/club/${clubId}/invitations`,
    invitation: (clubId: number, id: number) =>
      `/club/${clubId}/invitations/${id}`,
    resendInvitation: (clubId: number, id: number) =>
      `/club/${clubId}/invitations/${id}/resend`,
    sessions: (clubId: number) => `/club/${clubId}/sessions`,
    session: (clubId: number, id: number) => `/club/${clubId}/sessions/${id}`,
    cancelSession: (clubId: number, id: number) =>
      `/club/${clubId}/sessions/${id}/cancel`,
  },
  clubSessions: {
    forEvent: (eventId: number) => `/club-sessions/event/${eventId}`,
    attendance: '/club-sessions/attendance',
  },
  clubJoin: {
    code: (code: string) => `/club-join/code/${encodeURIComponent(code)}`,
    info: (token: string) => `/club-join/${encodeURIComponent(token)}`,
    accept: (token: string) => `/club-join/${encodeURIComponent(token)}/accept`,
  },
  athleteGroups: {
    list: '/athlete-groups',
    create: '/athlete-groups',
    group: (groupId: number) => `/athlete-groups/${groupId}`,
    athletes: (groupId: number) => `/athlete-groups/${groupId}/athletes`,
    athlete: (groupId: number, athleteId: number) =>
      `/athlete-groups/${groupId}/athletes/${athleteId}`,
    staff: (groupId: number) => `/athlete-groups/${groupId}/staff`,
  },
  coachJoinLink: {
    get: '/coach-join-link',
    rotate: '/coach-join-link/rotate',
    info: (token: string) => `/coach-join-link/${encodeURIComponent(token)}`,
    accept: (token: string) =>
      `/coach-join-link/${encodeURIComponent(token)}/accept`,
  },
  cycle: {
    create: '/cycle',
    update: (cycleId: number) => `/cycle/${cycleId}`,
    getMyCycles: '/cycle',
    getCycle: (cycleId: number) => `/cycle/${cycleId}`,
    deleteCycle: (cycleId: number) => `/cycle/${cycleId}`,
  },
  aiFeatures: {
    generateEvent: '/agent/ai/events/generate',
    modifyEvent: '/agent/ai/events/modify',
  },
  aiInsights: {
    request: '/agent/ai/insights',
    lookup: '/agent/ai/insights/lookup',
    get: (aiInsightId: number) => `/agent/ai/insights/${aiInsightId}`,
  },
  deviceAccess: {
    list: '/device-access',
    one: (mcpGrantId: number) => `/device-access/${mcpGrantId}`,
  },
  mcp: {
    info: '/mcp/info',
    connections: '/mcp/connections',
    connection: (mcpGrantId: number) => `/mcp/connections/${mcpGrantId}`,
    tokens: '/mcp/tokens',
    coaches: '/mcp/coaches',
    coach: (coachUserId: number) => `/mcp/coaches/${coachUserId}`,
    authorizeDetails: '/oauth/authorize/details',
    authorize: '/oauth/authorize',
  },
  aiSettings: {
    providers: '/ai/providers',
    credentials: '/ai/credentials',
    credential: (aiCredentialId: number) => `/ai/credentials/${aiCredentialId}`,
    testCredential: (aiCredentialId: number) =>
      `/ai/credentials/${aiCredentialId}/test`,
    models: '/ai/models',
    instructions: '/ai/instructions',
    access: '/ai/access',
    consent: '/ai/consent',
  },
  messages: {
    createThread: '/messages/threads',
    getThreads: '/messages/threads',
    getThread: (threadId: number) => `/messages/threads/${threadId}`,
    updateThread: (threadId: number) => `/messages/threads/${threadId}`,
    deleteThread: (threadId: number) => `/messages/threads/${threadId}`,
    createMessage: '/messages/messages',
    getThreadMessages: (threadId: number) =>
      `/messages/threads/${threadId}/messages`,
    getMessage: (messageId: number) => `/messages/messages/${messageId}`,
    updateMessage: (messageId: number) => `/messages/messages/${messageId}`,
    deleteMessage: (messageId: number) => `/messages/messages/${messageId}`,
    markAsRead: (threadId: number) => `/messages/threads/${threadId}/read`,
    broadcast: '/messages/broadcast',
    scheduled: '/messages/scheduled',
    scheduledMessage: (id: number) => `/messages/scheduled/${id}`,
    eventCommentCounts: '/messages/events/comments',
    eventComments: (eventId: number) => `/messages/events/${eventId}/comments`,
    eventCommentsRead: (eventId: number) =>
      `/messages/events/${eventId}/comments/read`,
  },
  workout: {
    // Note: Workouts are now managed through event endpoints
    reorder: (eventId: number) => `/event/${eventId}/workout/reorder`,
    duplicate: (eventId: number) => `/event/${eventId}/workout/duplicate`,
  },
  trainingLoad: {
    calculate: (activityId: number) => `/training-load/calculate/${activityId}`,
    activity: (activityId: number) => `/training-load/activity/${activityId}`,
    period: '/training-load/period',
    metrics: '/training-load/metrics',
    history: '/training-load/history',
    weeklySummary: '/training-load/weekly-summary',
    days: '/training-load/days',
    calendarSummary: '/training-load/calendar-summary',
    recalculate: '/training-load/recalculate',
  },
  subscription: {
    current: '/subscription/current',
    supporters: '/subscription/supporters',
    wall: '/subscription/wall',
    badge: '/subscription/badge',
    badges: '/subscription/badges',
    checkout: '/subscription/checkout',
    coachTrialSeen: '/subscription/coach-trial/seen',
    cancel: '/subscription/cancel',
    resume: '/subscription/resume',
    invoices: '/subscription/invoices',
    portal: '/subscription/portal',
    appleAccountToken: '/subscription/apple/account-token',
    appleTransactions: '/subscription/apple/transactions',
    googleAccountToken: '/subscription/google/account-token',
    googlePurchases: '/subscription/google/purchases',
  },
  migration: {
    list: '/migration/imports',
    create: '/migration/imports',
    get: (migrationImportId: number) =>
      `/migration/imports/${migrationImportId}`,
    confirm: (migrationImportId: number) =>
      `/migration/imports/${migrationImportId}/confirm`,
    undo: (migrationImportId: number) =>
      `/migration/imports/${migrationImportId}/undo`,
    help: '/migration/help',
  },
  seoPlan: {
    create: '/seo-plan',
    getPlan: (token: string) => `/seo-plan/${token}`,
    import: (token: string) => `/seo-plan/${token}/import`,
  },
} as const;

const client = axios.create({
  baseURL: getApiBaseUrl(),
});

/** The request got no answer: the device is offline or the API unreachable. */
export const isNetworkError = (error: unknown) =>
  isAxiosError(error) && !error.response;

/**
 * A failure that says nothing of the session: no answer, too many
 * requests, the server down, or a token that could not be renewed for
 * now. The session stays; the app tries again later.
 */
export const isTemporaryFailure = (error: unknown) =>
  isNetworkError(error) ||
  error instanceof TemporaryAuthError ||
  (isAxiosError(error) &&
    error.response !== undefined &&
    (error.response.status === 429 || error.response.status >= 500));

client.interceptors.request.use(async (config) => {
  config.baseURL = getApiBaseUrl();
  const token = await getAccessToken();
  // Sent without its token, the request would come back 401 and end a
  // session that is only waiting to be renewed
  if (!token && refreshFailedTemporarily()) throw new TemporaryAuthError();
  if (token?.refreshToken) {
    setItem(REFRESH_TOKEN, token.refreshToken);
    setItem(ACCESS_TOKEN, token.accessToken);
  }
  if (token) {
    config.headers.Authorization = `Bearer ${token.accessToken}`;
  }
  return config;
});

client.interceptors.response.use(undefined, async (error) => {
  if (isAxiosError(error) && error.response?.status === 401) {
    localStorage.removeItem(ACCESS_TOKEN);
    localStorage.removeItem(REFRESH_TOKEN);
    const queryClient = new QueryClient();
    queryClient.clear();
  }
  // Callers still need the failure: swallowing it made a wrong password look
  // like a broken response, and an unauthorized change like a success.
  throw error;
});

export default client;
