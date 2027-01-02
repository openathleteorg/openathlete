import activityMaps from '@/assets/whats-new/activity-maps.webp';
import aiAthlete from '@/assets/whats-new/ai-athlete.webp';
import aiCoach from '@/assets/whats-new/ai-coach.webp';
import clubs from '@/assets/whats-new/clubs.webp';
import coachDashboard from '@/assets/whats-new/coach-dashboard.webp';
import migration from '@/assets/whats-new/migration.webp';
import mobileRedesign from '@/assets/whats-new/mobile-redesign.webp';
import monitoring from '@/assets/whats-new/monitoring.webp';
import questionnaires from '@/assets/whats-new/questionnaires.webp';
import sleepNights from '@/assets/whats-new/sleep-nights.webp';
import strength from '@/assets/whats-new/strength.webp';
import trainingPlans from '@/assets/whats-new/training-plans.webp';
import trainingRoutes from '@/assets/whats-new/training-routes.webp';
import wbal from '@/assets/whats-new/wbal.webp';
import workoutFit from '@/assets/whats-new/workout-fit.webp';
import world from '@/assets/whats-new/world.webp';
import yearReview from '@/assets/whats-new/year-review.webp';
import { m } from '@/paraglide/messages';
import { WORLD_PATH, getPath } from '@/routes/paths';

import { Feature } from '@openathlete/shared';

export interface WhatsNewEntry {
  /** Stable: devices remember which entries were read by it */
  id: string;
  /** Day it reached the hosted instance (YYYY-MM-DD) */
  date: string;
  title: () => string;
  body: () => string;
  /** A screenshot of the feature, in src/assets/whats-new/<id>.webp */
  image: string;
  /**
   * Its entry in FEATURES, when the user's rights decide who has it: the
   * view then says whether they have it, and until when Supporters do alone
   */
  feature?: Feature;
  /** Shown to coaches only */
  audience?: 'coach';
  /** Where the feature lives, for those who have it */
  path?: string;
}

/**
 * What shipped, newest first. One entry per feature of some size, never a
 * fix: a new one lights the dot on the user menu and the Me tab.
 */
export const WHATS_NEW: readonly WhatsNewEntry[] = [
  {
    id: 'workout-fit',
    date: '2027-01-02',
    title: m.whats_new_workout_fit_title,
    body: m.whats_new_workout_fit_body,
    image: workoutFit,
    feature: Feature.TRAINING_ROUTES,
    path: getPath(['dashboard', 'calendar']),
  },
  {
    id: 'activity-maps',
    date: '2026-12-28',
    title: m.whats_new_activity_maps_title,
    body: m.whats_new_activity_maps_body,
    image: activityMaps,
    feature: Feature.ACTIVITY_MAPS,
    path: getPath(['dashboard', 'statistics']),
  },
  {
    id: 'training-routes',
    date: '2026-12-28',
    title: m.whats_new_training_routes_title,
    body: m.whats_new_training_routes_body,
    image: trainingRoutes,
    feature: Feature.TRAINING_ROUTES,
    path: getPath(['dashboard', 'calendar']),
  },
  {
    id: 'wbal',
    date: '2026-12-28',
    title: m.whats_new_wbal_title,
    body: m.whats_new_wbal_body,
    image: wbal,
    path: getPath(['dashboard', 'metrics']),
  },
  {
    id: 'training-plans',
    date: '2026-12-23',
    title: m.whats_new_training_plans_title,
    body: m.whats_new_training_plans_body,
    image: trainingPlans,
    feature: Feature.TRAINING_PLANS,
    path: getPath(['dashboard', 'plans']),
  },
  {
    id: 'mobile-redesign',
    date: '2026-12-22',
    title: m.whats_new_mobile_redesign_title,
    body: m.whats_new_mobile_redesign_body,
    image: mobileRedesign,
  },
  {
    id: 'sleep-nights',
    date: '2026-12-18',
    title: m.whats_new_sleep_nights_title,
    body: m.whats_new_sleep_nights_body,
    image: sleepNights,
    feature: Feature.SLEEP_NIGHTS,
    path: getPath(['dashboard', 'metrics']),
  },
  {
    id: 'ai-athlete',
    date: '2026-12-14',
    title: m.whats_new_ai_athlete_title,
    body: m.whats_new_ai_athlete_body,
    image: aiAthlete,
    feature: Feature.AI_WEEKLY_REVIEW,
    path: getPath(['dashboard', 'calendar']),
  },
  {
    id: 'ai-coach',
    date: '2026-12-14',
    title: m.whats_new_ai_coach_title,
    body: m.whats_new_ai_coach_body,
    image: aiCoach,
    feature: Feature.AI_ATHLETE_DIGEST,
    audience: 'coach',
  },
  {
    id: 'monitoring',
    date: '2026-12-11',
    title: m.whats_new_monitoring_title,
    body: m.whats_new_monitoring_body,
    image: monitoring,
    feature: Feature.COACH_READINESS,
    audience: 'coach',
    path: getPath(['dashboard', 'coach']),
  },
  {
    id: 'year-review',
    date: '2026-12-10',
    title: m.whats_new_year_review_title,
    body: m.whats_new_year_review_body,
    image: yearReview,
  },
  {
    id: 'world',
    date: '2026-12-08',
    title: m.whats_new_world_title,
    body: m.whats_new_world_body,
    image: world,
    feature: Feature.WORLD,
    path: WORLD_PATH,
  },
  {
    id: 'migration',
    date: '2026-12-01',
    title: m.whats_new_migration_title,
    body: m.whats_new_migration_body,
    image: migration,
    path: getPath(['dashboard', 'migration']),
  },
  {
    id: 'questionnaires',
    date: '2026-11-18',
    title: m.whats_new_questionnaires_title,
    body: m.whats_new_questionnaires_body,
    image: questionnaires,
  },
  {
    id: 'clubs',
    date: '2026-11-13',
    title: m.whats_new_clubs_title,
    body: m.whats_new_clubs_body,
    image: clubs,
    path: `${getPath(['dashboard', 'settings'])}?tab=clubs`,
  },
  {
    id: 'coach-dashboard',
    date: '2026-11-13',
    title: m.whats_new_coach_dashboard_title,
    body: m.whats_new_coach_dashboard_body,
    image: coachDashboard,
    audience: 'coach',
    path: getPath(['dashboard', 'coach']),
  },
  {
    id: 'strength',
    date: '2026-11-12',
    title: m.whats_new_strength_title,
    body: m.whats_new_strength_body,
    image: strength,
    path: getPath(['dashboard', 'calendar']),
  },
];
