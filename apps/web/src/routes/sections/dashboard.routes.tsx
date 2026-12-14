import { DashboardLayout } from '@/components/layouts';
import { LoadingScreen } from '@/components/loading-screen';
import { AuthGuard } from '@/guards';
import { SettingsPage } from '@/pages/dashboard/settings';
import { Suspense, lazy } from 'react';
import { Navigate, Outlet, RouteObject, useParams } from 'react-router-dom';

import { getPath } from '../paths';

function ProgressionRedirect() {
  const { athleteId } = useParams();
  return (
    <Navigate
      to={`${getPath(['dashboard', 'statistics'])}/${athleteId}`}
      replace
    />
  );
}

const IndexPage = lazy(() =>
  import('@/pages/dashboard').then((module) => ({
    default: module.DashboardPage,
  })),
);

const TodayPage = lazy(() =>
  import('@/pages/dashboard/today').then((module) => ({
    default: module.TodayPage,
  })),
);

const CalendarPage = lazy(() =>
  import('@/pages/dashboard/calendar').then((module) => ({
    default: module.CalendarPage,
  })),
);

const AthleteCalendarPage = lazy(() =>
  import('@/pages/dashboard/calendar/athlete').then((module) => ({
    default: module.AthleteCalendarPage,
  })),
);

const StatisticsPage = lazy(() =>
  import('@/pages/dashboard/statistics').then((module) => ({
    default: module.StatisticsPage,
  })),
);

const RecordsPage = lazy(() =>
  import('@/pages/dashboard/records').then((module) => ({
    default: module.RecordsPage,
  })),
);

const MetricsPage = lazy(() =>
  import('@/pages/dashboard/metrics').then((module) => ({
    default: module.MetricsPage,
  })),
);

const AthleteStatisticsPage = lazy(() =>
  import('@/pages/dashboard/statistics/athlete').then((module) => ({
    default: module.AthleteStatisticsPage,
  })),
);

const AthleteRecordsPage = lazy(() =>
  import('@/pages/dashboard/records/athlete').then((module) => ({
    default: module.AthleteRecordsPage,
  })),
);

const AthleteMetricsPage = lazy(() =>
  import('@/pages/dashboard/metrics/athlete').then((module) => ({
    default: module.AthleteMetricsPage,
  })),
);

const AthleteSettingsPage = lazy(() =>
  import('@/pages/dashboard/settings/athlete').then((module) => ({
    default: module.AthleteSettingsPage,
  })),
);

const NotesPage = lazy(() =>
  import('@/pages/dashboard/notes').then((module) => ({
    default: module.NotesPage,
  })),
);

const AthleteNotesPage = lazy(() =>
  import('@/pages/dashboard/notes').then((module) => ({
    default: module.AthleteNotesPage,
  })),
);

const ActivityPage = lazy(() =>
  import('@/pages/dashboard/activity').then((module) => ({
    default: module.ActivityPage,
  })),
);
const ActivityComparePage = lazy(() =>
  import('@/pages/dashboard/activity').then((module) => ({
    default: module.ActivityComparePage,
  })),
);
const MessagesPage = lazy(() =>
  import('@/pages/dashboard/messages').then((module) => ({
    default: module.MessagesPage,
  })),
);

const MigrationPage = lazy(() =>
  import('@/pages/dashboard/migration').then((module) => ({
    default: module.MigrationPage,
  })),
);

const questionnairePage = (
  name:
    | 'QuestionnairesPage'
    | 'QuestionnaireCreatePage'
    | 'QuestionnaireEditPage'
    | 'QuestionnaireAnswersPage'
    | 'AthleteQuestionnairesPage'
    | 'MyQuestionnairesPage',
) =>
  lazy(() =>
    import('@/pages/dashboard/questionnaires').then((module) => ({
      default: module[name],
    })),
  );
const QuestionnairesPage = questionnairePage('QuestionnairesPage');
const QuestionnaireCreatePage = questionnairePage('QuestionnaireCreatePage');
const QuestionnaireEditPage = questionnairePage('QuestionnaireEditPage');
const QuestionnaireAnswersPage = questionnairePage('QuestionnaireAnswersPage');
const AthleteQuestionnairesPage = questionnairePage(
  'AthleteQuestionnairesPage',
);
const MyQuestionnairesPage = questionnairePage('MyQuestionnairesPage');

const ProfilePage = lazy(() =>
  import('@/pages/dashboard/profile').then((module) => ({
    default: module.ProfilePage,
  })),
);

const CoachDashboardPage = lazy(() =>
  import('@/pages/dashboard/coach').then((module) => ({
    default: module.CoachDashboardPage,
  })),
);

const CoachMeasuresPage = lazy(() =>
  import('@/pages/dashboard/coach/measures').then((module) => ({
    default: module.CoachMeasuresPage,
  })),
);

const CoachReportPage = lazy(() =>
  import('@/pages/dashboard/coach/report').then((module) => ({
    default: module.CoachReportPage,
  })),
);

const MonitoringPage = lazy(() =>
  import('@/pages/dashboard/monitoring').then((module) => ({
    default: module.MonitoringPage,
  })),
);

const CoachAssistantPage = lazy(() =>
  import('@/pages/dashboard/assistant').then((module) => ({
    default: module.CoachAssistantPage,
  })),
);

const OnboardingPage = lazy(() =>
  import('@/pages/dashboard/onboarding').then((module) => ({
    default: module.OnboardingPage,
  })),
);

function SummaryRedirect() {
  const { athleteId } = useParams<{ athleteId: string }>();
  return (
    <Navigate
      to={`${getPath(['dashboard', 'calendar'])}/${athleteId}`}
      replace
    />
  );
}

export const dashboardRoutes: RouteObject[] = [
  {
    path: getPath(['dashboard']),
    element: (
      <AuthGuard>
        <DashboardLayout>
          <Suspense fallback={<LoadingScreen />}>
            <Outlet />
          </Suspense>
        </DashboardLayout>
      </AuthGuard>
    ),
    children: [
      { element: <IndexPage />, index: true },
      {
        path: getPath(['dashboard', 'coach']),
        element: <CoachDashboardPage />,
      },
      {
        path: getPath(['dashboard', 'coachMeasures']),
        element: <CoachMeasuresPage />,
      },
      {
        path: getPath(['dashboard', 'coachReport']),
        element: <CoachReportPage />,
      },
      {
        path: getPath(['dashboard', 'monitoring', 'athleteId']),
        element: <MonitoringPage />,
      },
      {
        path: getPath(['dashboard', 'onboarding']),
        element: <OnboardingPage />,
      },
      {
        path: getPath(['dashboard', 'today']),
        element: <TodayPage />,
      },
      {
        path: getPath(['dashboard', 'calendar']),
        element: <CalendarPage />,
      },
      {
        path: getPath(['dashboard', 'calendar', 'athleteId']),
        element: <AthleteCalendarPage />,
      },
      {
        // The Summary page was never finished: its old links open the calendar
        path: getPath(['dashboard', 'summary', 'athleteId']),
        element: <SummaryRedirect />,
      },
      {
        path: getPath(['dashboard', 'statistics']),
        element: <StatisticsPage />,
      },
      {
        path: getPath(['dashboard', 'statistics', 'athleteId']),
        element: <AthleteStatisticsPage />,
      },
      // The page merged into Statistics: old links and bookmarks still work
      {
        path: '/dashboard/progression',
        element: <Navigate to={getPath(['dashboard', 'statistics'])} replace />,
      },
      {
        path: '/dashboard/progression/:athleteId',
        element: <ProgressionRedirect />,
      },
      {
        path: getPath(['dashboard', 'records']),
        element: <RecordsPage />,
      },
      {
        path: getPath(['dashboard', 'records', 'athleteId']),
        element: <AthleteRecordsPage />,
      },
      {
        path: getPath(['dashboard', 'metrics']),
        element: <MetricsPage />,
      },
      {
        path: getPath(['dashboard', 'metrics', 'athleteId']),
        element: <AthleteMetricsPage />,
      },
      {
        path: getPath(['dashboard', 'notes']),
        element: <NotesPage />,
      },
      {
        path: getPath(['dashboard', 'notes', 'athleteId']),
        element: <AthleteNotesPage />,
      },
      {
        path: getPath(['dashboard', 'assistant', 'athleteId']),
        element: <CoachAssistantPage />,
      },
      {
        path: getPath(['dashboard', 'questionnaires']),
        element: <QuestionnairesPage />,
      },
      {
        path: getPath(['dashboard', 'questionnaires', 'create']),
        element: <QuestionnaireCreatePage />,
      },
      {
        path: getPath(['dashboard', 'questionnaires', 'edit']),
        element: <QuestionnaireEditPage />,
      },
      {
        path: getPath(['dashboard', 'questionnaires', 'answers']),
        element: <QuestionnaireAnswersPage />,
      },
      {
        path: getPath(['dashboard', 'questionnaires', 'athleteId']),
        element: <AthleteQuestionnairesPage />,
      },
      {
        path: getPath(['dashboard', 'my-questionnaires']),
        element: <MyQuestionnairesPage />,
      },
      {
        path: getPath(['dashboard', 'settings']),
        element: <SettingsPage />,
      },
      {
        path: getPath(['dashboard', 'settings', 'athleteId']),
        element: <AthleteSettingsPage />,
      },
      {
        path: getPath(['dashboard', 'activity', 'eventId']),
        element: <ActivityPage />,
      },
      {
        path: getPath(['dashboard', 'activity', 'compare']),
        element: <ActivityComparePage />,
      },
      {
        path: getPath(['dashboard', 'messages']),
        element: <MessagesPage />,
      },
      {
        path: getPath(['dashboard', 'migration']),
        element: <MigrationPage />,
      },
      {
        path: getPath(['dashboard', 'profile']),
        element: <ProfilePage />,
      },
    ],
  },
];
