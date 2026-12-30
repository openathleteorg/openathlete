import {
  formatCompactDuration,
  formatCompactKilometers,
} from '@/components/calendar/utils/week-summary';
import {
  garminActivityLabel,
  useHasGarminData,
} from '@/components/garmin-attribution/garmin-source';
import { SportIcon } from '@/components/sport-icon/sport-icon';
import { shareImageCard } from '@/components/statistics/year-card';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { activityPath } from '@/routes/paths';
import { hapticSelection } from '@/utils/haptics';
import { cn } from '@/utils/shadcn';
import { motion, useReducedMotion } from 'framer-motion';
import { ChevronRight, Share2, Sparkles } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

import type { WeekStoryData } from './week-story';

function Figure({ value, label }: { value: string; label: string }) {
  return (
    <span>
      <span className="block text-3xl font-semibold tracking-tight tabular-nums">
        {value}
      </span>
      <span className="text-sm opacity-70">{label}</span>
    </span>
  );
}

/** The week in three screens, one tap apart: done, best session, what comes */
export function WeekStoryCard({ story }: { story: WeekStoryData }) {
  const units = useUnits();
  const reduced = useReducedMotion();
  const hasGarminData = useHasGarminData();
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const { week, change, activities, best, next, nextBegan } = story;
  const time = formatCompactDuration(week.duration.done);
  const distance = (meters: number) =>
    `${formatCompactKilometers(meters, getLocale(), units.unitSystem)} ${units.distanceUnit}`;
  const elevation = (meters: number) =>
    `${Math.round(units.elevation(meters)).toLocaleString(getLocale())} ${units.elevationLabel}`;
  const garminLabel = garminActivityLabel(best);

  const share = () =>
    shareImageCard({
      name: 'openathlete-week',
      title: m.week_story_title(),
      lines: [
        [m.statistics_time_in_motion(), time],
        [m.statistics_activities(), String(activities)],
        ...(week.distance.done
          ? [[m.distance(), distance(week.distance.done)]]
          : []),
        ...(week.elevation.done
          ? [[m.elevation_gain(), elevation(week.elevation.done)]]
          : []),
      ],
      attribution: hasGarminData ? m.garmin_attribution_insights() : undefined,
    }).catch(() => toast.error(m.year_review_share_failed()));

  const pages: { kicker: string; body: ReactNode }[] = [
    {
      kicker: m.week_story_title(),
      body: (
        <>
          <span className="block text-7xl font-semibold tracking-tighter tabular-nums">
            {time}
          </span>
          {change !== null && (
            <span className="mt-3 block text-lg opacity-80">
              {m.week_story_change({
                percent: `${change > 0 ? '+' : ''}${Math.round(change * 100)}`,
              })}
            </span>
          )}
          <span className="mt-10 grid grid-cols-2 gap-6">
            <Figure
              value={String(activities)}
              label={m.statistics_activities()}
            />
            {week.distance.done > 0 && (
              <Figure
                value={distance(week.distance.done)}
                label={m.distance()}
              />
            )}
            {week.elevation.done > 0 && (
              <Figure
                value={elevation(week.elevation.done)}
                label={m.elevation_gain()}
              />
            )}
          </span>
          {hasGarminData && (
            <span className="mt-8 block text-xs opacity-60">
              {m.garmin_attribution_insights()}
            </span>
          )}
        </>
      ),
    },
    {
      kicker: m.week_story_best(),
      body: (
        <>
          <SportIcon
            sport={best.sport}
            className="size-12 invert dark:invert"
            decorative
          />
          <span className="mt-5 block text-4xl leading-tight font-semibold tracking-tight text-balance">
            {best.name}
          </span>
          {garminLabel && (
            <span
              className="mt-2 block text-xs opacity-60"
              data-garmin-attribution="activity"
            >
              {garminLabel}
            </span>
          )}
          <span className="mt-10 grid grid-cols-2 gap-6">
            <Figure
              value={formatCompactDuration(best.movingTime)}
              label={m.duration()}
            />
            {!!best.distance && (
              <Figure value={distance(best.distance)} label={m.distance()} />
            )}
          </span>
        </>
      ),
    },
    {
      kicker: nextBegan ? m.today_this_week() : m.week_story_next(),
      body:
        next.duration.planned > 0 ? (
          <>
            <span className="block text-7xl font-semibold tracking-tighter tabular-nums">
              {formatCompactDuration(next.duration.planned)}
            </span>
            <span className="mt-3 block text-lg opacity-80">
              {m.week_story_planned()}
            </span>
          </>
        ) : (
          <span className="block text-4xl leading-tight font-semibold tracking-tight text-balance">
            {m.today_week_nothing_planned()}
          </span>
        ),
    },
  ];
  const last = page === pages.length - 1;
  const go = (step: number) => {
    hapticSelection();
    setPage((value) => Math.min(pages.length - 1, Math.max(0, value + step)));
  };

  return (
    <>
      <button
        type="button"
        className="flex min-h-16 w-full items-center gap-3 rounded-2xl bg-secondary p-4 text-left transition-transform duration-(--motion-fast) active:scale-[0.985]"
        onClick={() => {
          setPage(0);
          setOpen(true);
        }}
        data-week-story
      >
        <Sparkles className="size-5 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 font-medium">
          {m.week_story_open()}
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground/60" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          mobileFullscreen
          aria-describedby={undefined}
          className="flex flex-col overflow-hidden bg-primary text-primary-foreground dark:bg-card dark:text-card-foreground [&>button:last-child]:text-inherit"
          data-week-story-page={page}
        >
          <div className="flex gap-1 pr-11" aria-hidden>
            {pages.map(({ kicker }, index) => (
              <span
                key={kicker}
                className={cn(
                  'h-1 flex-1 rounded-full bg-current transition-opacity',
                  index > page && 'opacity-25',
                )}
              />
            ))}
          </div>
          {/* Taps on either side, as in any story; the buttons below say it */}
          <div
            className="flex min-h-0 flex-1 flex-col justify-center overflow-y-auto px-2"
            onClick={({ clientX }) =>
              go(clientX < window.innerWidth / 3 ? -1 : 1)
            }
          >
            <motion.div
              key={page}
              initial={reduced ? false : { opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, ease: [0.32, 0.72, 0, 1] }}
              aria-live="polite"
            >
              <DialogTitle className="mb-4 text-base font-medium opacity-70">
                {pages[page].kicker}
              </DialogTitle>
              {pages[page].body}
            </motion.div>
          </div>
          <div className="flex gap-2">
            {page === 1 ? (
              <Button
                asChild
                variant="ghost"
                className="flex-1 bg-current/10 text-inherit hover:bg-current/20 hover:text-inherit"
              >
                <Link to={activityPath(best.eventId)}>
                  {m.today_open_session()}
                </Link>
              </Button>
            ) : (
              <Button
                variant="ghost"
                className="flex-1 bg-current/10 text-inherit hover:bg-current/20 hover:text-inherit"
                onClick={share}
              >
                <Share2 />
                {m.statistics_review_share()}
              </Button>
            )}
            <Button
              className="flex-1 bg-background text-foreground hover:bg-background/90 dark:bg-primary dark:text-primary-foreground"
              onClick={() => (last ? setOpen(false) : go(1))}
              data-week-story-next
            >
              {last ? m.ui_close() : m.onboarding_continue()}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
