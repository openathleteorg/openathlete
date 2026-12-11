/**
 * Product screenshots, captured from the seeded demo accounts by
 * scripts/screenshots (desktop 1440×900 and phone 390×844, at 2x).
 * Pages pick them by key, so recapturing never touches page code.
 */
import activity from './screenshots/desktop-activity-intervals-laps.webp';
import activityMap from './screenshots/desktop-activity-race.webp';
import aiGenerate from './screenshots/desktop-activity-trail.webp';
import calendarMonth from './screenshots/desktop-calendar-month.webp';
import season from './screenshots/desktop-calendar-season.webp';
import calendarWeek from './screenshots/desktop-calendar-week.webp';
import clubDashboard from './screenshots/desktop-club-dashboard.webp';
import clubSessions from './screenshots/desktop-club-sessions.webp';
import coachAthleteCalendar from './screenshots/desktop-coach-athlete-calendar.webp';
import questionnaireWeeks from './screenshots/desktop-coach-athlete-questionnaires.webp';
import coachRoster from './screenshots/desktop-coach-athletes.webp';
import coachDashboard from './screenshots/desktop-coach-dashboard.webp';
import coachReadiness from './screenshots/desktop-coach-readiness.webp';
import chat from './screenshots/desktop-messages.webp';
import metrics from './screenshots/desktop-metrics.webp';
import planForGroup from './screenshots/desktop-plan-for-group.webp';
import player from './screenshots/desktop-player-exercise.webp';
import questionnaireAnswers from './screenshots/desktop-questionnaire-answers.webp';
import records from './screenshots/desktop-records.webp';
import sessionDetail from './screenshots/desktop-session-detail.webp';
import aiSettings from './screenshots/desktop-settings-ai-keys.webp';
import integrations from './screenshots/desktop-settings-connectors.webp';
import subscription from './screenshots/desktop-settings-subscription.webp';
import zones from './screenshots/desktop-settings-zones.webp';
import capacities from './screenshots/desktop-statistics-capacities-trail.webp';
import trainingLoad from './screenshots/desktop-statistics-load.webp';
import strengthEditor from './screenshots/desktop-strength-editor.webp';
import workoutLibrary from './screenshots/desktop-template-library.webp';
import workoutEditor from './screenshots/desktop-workout-editor.webp';
import mobileActivity from './screenshots/mobile-activity.webp';
import mobileBroadcast from './screenshots/mobile-broadcast.webp';
import mobileCalendar from './screenshots/mobile-calendar.webp';
import mobileClubSession from './screenshots/mobile-club-session-athlete.webp';
import mobileChat from './screenshots/mobile-messages.webp';
import mobileMyQuestionnaires from './screenshots/mobile-my-questionnaires.webp';
import mobilePlanForGroup from './screenshots/mobile-plan-for-group.webp';
import mobilePlayer from './screenshots/mobile-player-exercise.webp';
import mobilePlayerRest from './screenshots/mobile-player-rest.webp';
import mobileQuestionnaire from './screenshots/mobile-questionnaire-answer.webp';
import mobileStrength from './screenshots/mobile-strength-editor.webp';
import mobileHome from './screenshots/mobile-today.webp';
import mobileWorkout from './screenshots/mobile-workout-detail.webp';

export const shots = {
  questionnaireAnswers,
  questionnaireWeeks,
  mobileQuestionnaire,
  mobileMyQuestionnaires,
  clubSessions,
  planForGroup,
  clubDashboard,
  mobileClubSession,
  mobilePlanForGroup,
  mobileBroadcast,
  calendarMonth,
  calendarWeek,
  season,
  workoutEditor,
  workoutLibrary,
  sessionDetail,
  strengthEditor,
  player,
  activity,
  activityMap,
  records,
  capacities,
  trainingLoad,
  metrics,
  zones,
  aiSettings,
  aiGenerate,
  integrations,
  subscription,
  coachDashboard,
  coachReadiness,
  coachRoster,
  coachAthleteCalendar,
  chat,
  mobileHome,
  mobileCalendar,
  mobileActivity,
  mobileWorkout,
  mobileChat,
  mobilePlayer,
  mobilePlayerRest,
  mobileStrength,
};

export type ShotKey = keyof typeof shots;
