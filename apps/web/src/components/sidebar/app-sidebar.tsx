import {
  useGetMyCoachedAthletesQuery,
  useGetMyCoachesQuery,
} from '@/api/athlete';
import logoDarkSrc from '@/assets/logos/logo_dark.svg';
import logoWhiteSrc from '@/assets/logos/logo_white.svg';
import { CoachAthleteNav } from '@/components/coach-nav/coach-athlete-nav';
import { FinderButton } from '@/components/finder/finder-button';
import { CollapsedAthleteMenu } from '@/components/sidebar/collapsed-athlete-menu';
import { GarminReconnectNotice } from '@/components/sidebar/garmin-reconnect-notice';
import { NavMain } from '@/components/sidebar/nav-main';
import { NavUser } from '@/components/sidebar/nav-user';
import { SpaceSwitcher } from '@/components/sidebar/space-switcher';
import { SupportReminder } from '@/components/sidebar/support-reminder';
import { Button } from '@/components/ui/button';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar';
import { YearReviewButton } from '@/components/year-review/entry/year-review-button';
import { useSpaceContext } from '@/contexts/space';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { WorldNavLink } from '@/world/brand/world-nav-link';
import {
  Activity,
  Calendar,
  ClipboardList,
  CogIcon,
  MedalIcon,
  MessageCircle,
  NotebookPen,
  PieChart,
  Route,
  User,
  Users,
  X,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { ComponentProps, useMemo } from 'react';
import { Link } from 'react-router-dom';

import { UserRole } from '@openathlete/shared';

export function AppSidebar({ ...props }: ComponentProps<typeof Sidebar>) {
  const { space } = useSpaceContext();
  const { data: athletes } = useGetMyCoachedAthletesQuery();
  const { data: coaches } = useGetMyCoachesQuery();
  const { resolvedTheme } = useTheme();
  const { isMobile, setOpenMobile, state } = useSidebar();
  const showAthleteSelector =
    space === 'COACH' && state === 'collapsed' && !isMobile;

  const handleLogoClick = () => {
    // Close sidebar on mobile when clicking logo
    if (isMobile) {
      setOpenMobile(false);
    }
  };

  const sidebarNavigation = useMemo(() => {
    if (space === 'COACH') {
      type SidebarItem = Parameters<typeof NavMain>[0]['items'][number];
      const baseItems: SidebarItem[] = [
        {
          title: m.dashboard(),
          url: getPath(['dashboard', 'coach']),
          icon: PieChart,
          spaces: ['COACH'] as UserRole[],
        },
        {
          title: m.messages(),
          url: getPath(['dashboard', 'messages']),
          icon: MessageCircle,
          spaces: ['COACH'] as UserRole[],
        },
        {
          title: m.questionnaires(),
          url: getPath(['dashboard', 'questionnaires']),
          icon: ClipboardList,
          spaces: ['COACH'] as UserRole[],
        },
        {
          title: m.coach_notes(),
          url: getPath(['dashboard', 'notes']),
          icon: NotebookPen,
          spaces: ['COACH'] as UserRole[],
        },
        {
          title: m.training_plans(),
          url: getPath(['dashboard', 'plans']),
          icon: ClipboardList,
          spaces: ['COACH'] as UserRole[],
        },
        {
          title: m.coach_routes(),
          url: getPath(['dashboard', 'routes']),
          icon: Route,
          spaces: ['COACH'] as UserRole[],
        },
      ];
      const athleteGroups: SidebarItem[] = (athletes || []).map((athlete) => ({
        title: athlete.user?.firstName + ' ' + athlete.user?.lastName,
        icon: User,
        spaces: ['COACH'] as UserRole[],
        items: [
          // {
          //   title: m.summary(),
          //   url: getPath(['dashboard', 'summary']) + `/${athlete.athleteId}`,
          //   icon: FileText,
          // },
          {
            title: m.calendar(),
            url: getPath(['dashboard', 'calendar']) + `/${athlete.athleteId}`,
            icon: Calendar,
          },
          {
            title: m.statistics(),
            url: getPath(['dashboard', 'statistics']) + `/${athlete.athleteId}`,
            icon: PieChart,
          },
          {
            title: m.records(),
            url: getPath(['dashboard', 'records']) + `/${athlete.athleteId}`,
            icon: MedalIcon,
          },
          {
            title: m.metrics(),
            url: getPath(['dashboard', 'metrics']) + `/${athlete.athleteId}`,
            icon: Activity,
          },
          {
            title: m.questionnaires(),
            url:
              getPath(['dashboard', 'questionnaires']) +
              `/${athlete.athleteId}`,
            icon: ClipboardList,
          },
          {
            title: m.coach_notes(),
            url: getPath(['dashboard', 'notes']) + `/${athlete.athleteId}`,
            icon: NotebookPen,
          },
          {
            title: m.settings(),
            url: getPath(['dashboard', 'settings']) + `/${athlete.athleteId}`,
            icon: CogIcon,
          },
        ],
      })) as SidebarItem[];
      return [...baseItems, ...athleteGroups];
    }

    return [
      {
        title: m.calendar(),
        url: getPath(['dashboard', 'calendar']),
        icon: Calendar,
        spaces: ['ATHLETE'] as UserRole[],
      },
      {
        title: m.statistics(),
        url: getPath(['dashboard', 'statistics']),
        icon: PieChart,
        spaces: ['ATHLETE'] as UserRole[],
      },
      {
        title: m.records(),
        url: getPath(['dashboard', 'records']),
        icon: MedalIcon,
        spaces: ['ATHLETE'] as UserRole[],
      },
      {
        title: m.metrics(),
        url: getPath(['dashboard', 'metrics']),
        icon: Activity,
        spaces: ['ATHLETE'] as UserRole[],
      },
      // Questionnaires come from coaches: an athlete alone has none
      ...(coaches?.length
        ? [
            {
              title: m.questionnaires(),
              url: getPath(['dashboard', 'my-questionnaires']),
              icon: ClipboardList,
              spaces: ['ATHLETE'] as UserRole[],
            },
          ]
        : []),
      {
        title: m.training_plans(),
        url: getPath(['dashboard', 'plans']),
        icon: ClipboardList,
        spaces: ['ATHLETE'] as UserRole[],
      },
      {
        title: m.coach_routes(),
        url: getPath(['dashboard', 'routes']),
        icon: Route,
        spaces: ['ATHLETE'] as UserRole[],
      },
      {
        title: m.messages(),
        url: getPath(['dashboard', 'messages']),
        icon: MessageCircle,
        spaces: ['ATHLETE'] as UserRole[],
      },
      // Coaches would otherwise only find their dashboard in the space
      // switcher
      ...(athletes?.length
        ? [
            {
              title: m.coach_dashboard_nav(),
              url: getPath(['dashboard', 'coach']),
              icon: Users,
              spaces: ['ATHLETE'] as UserRole[],
            },
          ]
        : []),
    ];
  }, [athletes, coaches, space]);

  return (
    <Sidebar collapsible="icon" variant="inset" {...props}>
      <SidebarHeader>
        <div className="flex items-center justify-between gap-2 px-0.5 py-1 w-full">
          <Link
            to={getPath(['dashboard'])}
            onClick={handleLogoClick}
            className="flex items-center justify-center gap-2 w-full min-w-0"
          >
            <img
              src={resolvedTheme === 'dark' ? logoWhiteSrc : logoDarkSrc}
              alt={m.ui_logo_alt()}
              className="h-10 w-10"
            />
          </Link>
          {isMobile && (
            <Button
              variant="ghost"
              size="icon"
              className="size-11 shrink-0"
              aria-label={m.ui_close()}
              onClick={() => setOpenMobile(false)}
            >
              <X className="size-5" />
            </Button>
          )}
        </div>
        <SpaceSwitcher />
      </SidebarHeader>
      <SidebarContent>
        <FinderButton />
        {/* Athletes have their own list: one line each, with a search */}
        <NavMain items={sidebarNavigation.filter((item) => !item.items)} />
        {space === 'ATHLETE' && <WorldNavLink />}
        {showAthleteSelector ? (
          <CollapsedAthleteMenu
            athletes={sidebarNavigation.filter((item) => item.items)}
          />
        ) : (
          space === 'COACH' && (
            <CoachAthleteNav
              athletes={(athletes ?? []).map((athlete) => ({
                athleteId: athlete.athleteId,
                name: `${athlete.user?.firstName ?? ''} ${athlete.user?.lastName ?? ''}`.trim(),
              }))}
            />
          )
        )}
      </SidebarContent>
      <SidebarFooter>
        <YearReviewButton variant="sidebar" />
        <GarminReconnectNotice />
        <SupportReminder />
        <NavUser />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
