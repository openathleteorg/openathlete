import { useGetMyCoachesQuery } from '@/api/athlete';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { hapticSelection } from '@/utils/haptics';
import { cn } from '@/utils/shadcn';
import { motion } from 'framer-motion';
import { MessageCircle } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';

import { coachedAthleteId, sectionOf } from './app-navigation';

const OWN_SECTIONS = ['statistics', 'records', 'metrics'];
/** An athlete with a coach also finds their questionnaires there */
const COACHED_SECTIONS = [...OWN_SECTIONS, 'my-questionnaires'];

/** What a coach sees of an athlete, in four places */
const COACH_GROUPS = [
  { id: 'summary', label: m.summary, sections: ['summary'] },
  { id: 'calendar', label: m.calendar, sections: ['calendar'] },
  { id: 'progress', label: m.nav_tab_progress, sections: OWN_SECTIONS },
  {
    id: 'followup',
    label: m.coach_tab_followup,
    sections: ['notes', 'questionnaires', 'settings'],
  },
];

/**
 * Switches between the sections of one tab: Statistics, Records and Metrics,
 * or everything a coach can see of an athlete.
 */
export function AppSectionTabs({
  userId,
}: {
  /** The account of the athlete a coach is looking at, to write to them */
  userId?: number;
}) {
  const { pathname } = useLocation();
  const athleteId = coachedAthleteId(pathname);
  const { data: coaches } = useGetMyCoachesQuery();
  const labels: Record<string, string> = {
    calendar: m.calendar(),
    summary: m.dashboard(),
    statistics: m.statistics(),
    records: m.records(),
    metrics: m.metrics(),
    notes: m.coach_notes(),
    questionnaires: m.questionnaires(),
    'my-questionnaires': m.questionnaires(),
    settings: m.settings(),
  };
  const current = sectionOf(pathname) ?? '';
  // On that page the row is certain before the coaches are known
  const own =
    coaches?.length || current === 'my-questionnaires'
      ? COACHED_SECTIONS
      : OWN_SECTIONS;
  const group = COACH_GROUPS.find(({ sections }) => sections.includes(current));
  const sections = athleteId ? (group?.sections ?? []) : own;
  const nav = useRef<HTMLElement>(null);
  // The row scrolls: the current section stays in sight, even the last one
  useEffect(() => {
    nav.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [pathname, sections.length]);
  if (!athleteId && !own.includes(current)) {
    return null;
  }

  const pills = sections.length > 1 && (
    <nav
      ref={nav}
      aria-label={labels[current]}
      className="scrollbar-hide flex gap-1.5 overflow-x-auto px-4 pb-2"
    >
      {sections.map((section) => (
        <NavLink
          key={section}
          to={
            athleteId
              ? `${getPath(['dashboard', section])}/${athleteId}`
              : getPath(['dashboard', section])
          }
          replace
          onClick={hapticSelection}
          className={({ isActive }) =>
            cn(
              'relative flex h-10 shrink-0 items-center rounded-full px-4 text-sm font-medium transition-colors',
              isActive
                ? 'text-primary-foreground'
                : 'bg-secondary text-secondary-foreground',
            )
          }
        >
          {({ isActive }) => (
            <>
              {isActive && (
                <motion.span
                  layoutId="app-section-indicator"
                  className="absolute inset-0 rounded-full bg-primary"
                  transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                />
              )}
              <span className="relative">{labels[section]}</span>
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );
  if (!athleteId) return pills;
  return (
    <>
      <nav
        aria-label={m.athlete()}
        className="flex items-center gap-1 px-3 pb-1"
        data-athlete-tabs
      >
        {COACH_GROUPS.map(({ id, label, sections: [first] }) => {
          const active = id === group?.id;
          return (
            <Link
              key={id}
              to={`${getPath(['dashboard', first])}/${athleteId}`}
              replace
              onClick={hapticSelection}
              aria-current={active ? 'true' : undefined}
              className={cn(
                'relative flex h-11 min-w-0 flex-auto items-center justify-center px-1.5 text-sm font-medium transition-colors',
                active ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              <span className="truncate">{label()}</span>
              {active && (
                <motion.span
                  layoutId="athlete-tab-indicator"
                  className="absolute inset-x-1.5 bottom-0 h-0.5 rounded-full bg-primary"
                  transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                />
              )}
            </Link>
          );
        })}
        {userId && (
          <Link
            to={`${getPath(['dashboard', 'messages'])}?with=${userId}`}
            aria-label={m.coach_message_action()}
            className="flex size-11 shrink-0 items-center justify-center rounded-full active:bg-accent"
            data-athlete-message
          >
            <MessageCircle className="size-5" aria-hidden />
          </Link>
        )}
      </nav>
      {pills}
    </>
  );
}
