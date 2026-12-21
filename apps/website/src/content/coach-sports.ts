/**
 * The sports with a coaches page of their own (/coaches/<slug>). Texts live
 * in the message catalogs under `coachsport_<prefix>_…`; `links` are pages
 * of this site a coach of that sport sends athletes to.
 */
export const COACH_SPORTS = [
  {
    slug: 'running',
    prefix: 'run',
    links: [
      '/tools/vma-pace-table',
      '/tools/vma',
      '/training-plans/running',
      '/pace-charts',
    ],
  },
  {
    slug: 'trail-running',
    prefix: 'trail',
    links: [
      '/tools/trail-time-estimator',
      '/tools/grade-adjusted-pace',
      '/training-plans/trail',
      '/learn/km-effort',
    ],
  },
  {
    slug: 'triathlon',
    prefix: 'tri',
    links: [
      '/features/workout-builder',
      '/connect',
      '/learn/ftp',
      '/learn/critical-speed',
    ],
  },
  {
    slug: 'cycling',
    prefix: 'bike',
    links: [
      '/world',
      '/learn/ftp',
      '/features/training-load',
      '/switch/trainingpeaks',
    ],
  },
] as const;

export type CoachSport = (typeof COACH_SPORTS)[number];

export function findCoachSport(slug: string): CoachSport | undefined {
  return COACH_SPORTS.find((sport) => sport.slug === slug);
}
