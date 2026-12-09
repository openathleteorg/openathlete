import { useWorldProgressQuery } from '@/api/world/world.hooks';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { cn } from '@/utils/shadcn';
import * as Dialog from '@radix-ui/react-dialog';

import {
  STREAK_DAY_MIN_S,
  WORLD_CATALOGUE,
  type WorldChallengeState,
  type WorldLevel,
} from '@openathlete/shared';

import { formatDuration, formatKm } from '../format';
import { WorldButton } from '../kit';
import { CheckIcon, CloseIcon, FlameIcon } from '../kit/icons';
import { CHALLENGE_LOOK, challengeLabel } from './challenge-look';
import { itemName } from './item-labels';
import { ItemThumb } from './item-thumb';
import { SparkIcon } from './spark';

/** Where a challenge stands, in its own unit */
function progressLabel(challenge: WorldChallengeState) {
  const value = Math.min(challenge.progress, challenge.target);
  switch (challenge.kind) {
    case 'distance':
      return `${formatKm(value)} / ${formatKm(challenge.target, 0)} km`;
    case 'time':
      return `${formatDuration(value)} / ${formatDuration(challenge.target)}`;
    case 'ascent':
      return `${Math.round(value)} / ${challenge.target} m`;
    default:
      return `${value} / ${challenge.target}`;
  }
}

/** The level in a ring that fills toward the next */
export function LevelRing({
  level,
  lifetime,
  className,
}: {
  level: WorldLevel;
  lifetime: number;
  className?: string;
}) {
  const share =
    level.next === null
      ? 1
      : (lifetime - level.floor) / (level.next - level.floor);
  const r = 20;
  const length = 2 * Math.PI * r;
  return (
    <span
      className={cn(
        'relative grid size-12 shrink-0 place-items-center',
        className,
      )}
      role="img"
      aria-label={m.world_level_label({ level: level.level })}
    >
      <svg
        viewBox="0 0 48 48"
        className="absolute inset-0 -rotate-90"
        aria-hidden
      >
        <circle
          cx="24"
          cy="24"
          r={r}
          fill="var(--w-ink)"
          stroke="rgb(238 242 255 / 0.12)"
          strokeWidth="4"
        />
        <circle
          cx="24"
          cy="24"
          r={r}
          fill="none"
          stroke="url(#w-level-ring)"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={`${Math.max(0.02, Math.min(1, share)) * length} ${length}`}
          className="transition-[stroke-dasharray] duration-700"
        />
        <defs>
          <linearGradient id="w-level-ring" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ffd166" />
            <stop offset="1" stopColor="#ff8c5c" />
          </linearGradient>
        </defs>
      </svg>
      <span className="w-display relative text-[18px] leading-none font-bold tabular-nums">
        {level.level}
      </span>
    </span>
  );
}

/** A small ring per challenge, its icon inside: done ones full and ticked */
function ChallengeDot({ challenge }: { challenge: WorldChallengeState }) {
  const look = CHALLENGE_LOOK[challenge.kind];
  const share = Math.min(1, challenge.progress / challenge.target);
  const r = 15;
  const length = 2 * Math.PI * r;
  return (
    <span
      className="relative grid size-9 shrink-0 place-items-center"
      style={{ color: look.color }}
      title={challengeLabel(challenge.kind, challenge.target)}
    >
      <svg
        viewBox="0 0 36 36"
        className="absolute inset-0 -rotate-90"
        aria-hidden
      >
        <circle
          cx="18"
          cy="18"
          r={r}
          fill="none"
          stroke="rgb(238 242 255 / 0.12)"
          strokeWidth="3"
        />
        <circle
          cx="18"
          cy="18"
          r={r}
          fill={challenge.done ? 'currentColor' : 'none'}
          fillOpacity={challenge.done ? 0.18 : 0}
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={`${Math.max(0.001, share) * length} ${length}`}
        />
      </svg>
      <span className="relative size-[18px] [&>svg]:size-full">
        {challenge.done ? <CheckIcon /> : look.icon}
      </span>
    </span>
  );
}

/** When the week's challenges change: "in 3 days" */
function endsIn(endsAt: string) {
  const format = new Intl.RelativeTimeFormat(getLocale(), { numeric: 'auto' });
  const hours = (new Date(endsAt).getTime() - Date.now()) / 3_600_000;
  return hours < 36
    ? format.format(Math.max(1, Math.round(hours)), 'hour')
    : format.format(Math.round(hours / 24), 'day');
}

/**
 * The hub's week: the streak's flame, the days ridden toward the week's
 * goal, the three challenges as rings. Opens the week's panel
 */
export function WeekCard({ onOpen }: { onOpen: () => void }) {
  const { data: progress } = useWorldProgressQuery();
  if (!progress) return null;
  const { week } = progress;
  const lit = week.streak > 0;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-panel flex items-center gap-3 rounded-[18px] p-3 text-left transition-transform hover:-translate-y-px active:scale-[0.99]"
    >
      <span
        className={cn(
          'relative grid size-11 shrink-0 place-items-center rounded-full',
          lit
            ? 'w-breathe bg-[rgb(255_140_92/0.16)] text-[var(--w-mango)]'
            : 'bg-[rgb(238_242_255/0.06)] text-[var(--w-mute)]',
        )}
      >
        <FlameIcon className="size-6" />
        {lit && (
          <span className="w-display absolute -right-1 -bottom-1 grid min-w-5 place-items-center rounded-full bg-[var(--w-mango)] px-1 text-[11px] font-bold text-[var(--w-ink)] tabular-nums">
            {week.streak}
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="w-label block text-[var(--w-mute)]">
          {m.world_week_title()}
        </span>
        <span className="block truncate text-[13.5px] font-semibold">
          {lit
            ? m.world_week_streak({ count: week.streak })
            : m.world_week_days({ days: week.days, goal: week.goalDays })}
        </span>
      </span>
      <span className="flex shrink-0 gap-1">
        {week.challenges.map((challenge) => (
          <ChallengeDot key={challenge.id} challenge={challenge} />
        ))}
      </span>
    </button>
  );
}

/**
 * The week in full: the streak and its rule, each challenge with its bar
 * and its Sparks, when they change; the level, what it opens next
 */
export function WeekPanel({
  open,
  onOpenChange,
  container,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  container: HTMLElement | null;
}) {
  const { data: progress } = useWorldProgressQuery();
  if (!progress) return null;
  const { week, level, lifetime } = progress;
  const nextRewards = WORLD_CATALOGUE.filter(
    (item) => item.level && item.level > level.level,
  )
    .sort((a, b) => a.level! - b.level!)
    .slice(0, 3);
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal container={container}>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgb(5_12_52/0.6)]" />
        <Dialog.Content className="w-sheet-in fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[90dvh] w-full max-w-[560px] flex-col overflow-hidden rounded-t-[24px] bg-[var(--w-ink)] text-[var(--w-text)] outline-none md:top-1/2 md:bottom-auto md:-translate-y-1/2 md:rounded-[24px]">
          <header className="flex items-start gap-3 border-b border-[var(--w-line)] px-6 py-4">
            <div className="min-w-0">
              <Dialog.Title className="w-display text-xl font-bold">
                {m.world_week_title()}
              </Dialog.Title>
              <Dialog.Description className="text-[13px] text-[var(--w-mute)]">
                {m.world_week_renew({ when: endsIn(week.endsAt) })}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <WorldButton
                variant="secondary"
                size="sm"
                icon
                className="ml-auto shrink-0"
                aria-label={m.world_close()}
              >
                <CloseIcon />
              </WorldButton>
            </Dialog.Close>
          </header>
          <div className="grid min-h-0 gap-5 overflow-y-auto px-6 py-5">
            <section className="flex items-center gap-4 rounded-[18px] bg-[rgb(255_140_92/0.08)] p-4">
              <span className="grid size-14 shrink-0 place-items-center rounded-full bg-[rgb(255_140_92/0.16)] text-[var(--w-mango)]">
                <FlameIcon className="size-8" />
              </span>
              <div className="grid min-w-0 gap-1.5">
                <p className="w-display text-lg font-bold">
                  {week.streak > 0
                    ? m.world_week_streak({ count: week.streak })
                    : m.world_week_streak_none()}
                </p>
                <p className="text-[13px] text-[var(--w-text-soft)]">
                  {m.world_week_rule({
                    goal: week.goalDays,
                    minutes: STREAK_DAY_MIN_S / 60,
                  })}
                </p>
                <span
                  className="flex gap-1.5"
                  aria-label={m.world_week_days({
                    days: week.days,
                    goal: week.goalDays,
                  })}
                >
                  {Array.from(
                    { length: Math.max(week.goalDays, week.days) },
                    (_, i) => (
                      <span
                        key={i}
                        className={cn(
                          'h-2 w-8 rounded-full',
                          i < week.days
                            ? 'bg-[var(--w-mango)]'
                            : 'bg-[rgb(238_242_255/0.14)]',
                        )}
                      />
                    ),
                  )}
                </span>
              </div>
            </section>

            <section className="grid gap-2">
              <h3 className="w-label text-[var(--w-mute)]">
                {m.world_week_challenges()}
              </h3>
              <ul className="grid gap-2">
                {week.challenges.map((challenge) => {
                  const look = CHALLENGE_LOOK[challenge.kind];
                  const share = Math.min(
                    1,
                    challenge.progress / challenge.target,
                  );
                  return (
                    <li
                      key={challenge.id}
                      className={cn(
                        'flex items-center gap-3 rounded-[16px] border border-[var(--w-line)] px-3 py-3',
                        challenge.done &&
                          'border-[var(--w-mint)] bg-[rgb(76_255_169/0.06)]',
                      )}
                    >
                      <span
                        className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-[rgb(238_242_255/0.06)] [&>svg]:size-5"
                        style={{ color: look.color }}
                      >
                        {challenge.done ? <CheckIcon /> : look.icon}
                      </span>
                      <span className="grid min-w-0 flex-1 gap-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-[14px] font-semibold">
                            {challengeLabel(challenge.kind, challenge.target)}
                          </span>
                          <span className="shrink-0 text-[12px] text-[var(--w-mute)] tabular-nums">
                            {progressLabel(challenge)}
                          </span>
                        </span>
                        <span className="relative h-2 overflow-hidden rounded-full bg-[rgb(238_242_255/0.12)]">
                          <span
                            className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-700"
                            style={{
                              width: `${share * 100}%`,
                              background: look.color,
                            }}
                          />
                        </span>
                      </span>
                      <span
                        className={cn(
                          'w-display flex shrink-0 items-center gap-1 text-[14px] font-bold tabular-nums',
                          challenge.done
                            ? 'text-[var(--w-mute)] line-through'
                            : 'text-[#4cffa9]',
                        )}
                      >
                        +{challenge.sparks}
                        <SparkIcon className="size-4" />
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className="grid gap-3">
              <h3 className="w-label text-[var(--w-mute)]">
                {m.world_level_title()}
              </h3>
              <div className="flex items-center gap-3">
                <LevelRing
                  level={level}
                  lifetime={lifetime}
                  className="size-14"
                />
                <p className="text-[13px] text-[var(--w-text-soft)]">
                  {level.next === null
                    ? m.world_level_max()
                    : m.world_level_next({
                        sparks: (level.next - lifetime).toLocaleString(
                          getLocale(),
                        ),
                        level: level.level + 1,
                      })}
                </p>
              </div>
              {nextRewards.length > 0 && (
                <ul className="grid gap-2 sm:grid-cols-3">
                  {nextRewards.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center gap-2 rounded-[14px] bg-[rgb(238_242_255/0.05)] px-3 py-2"
                    >
                      <ItemThumb item={item} />
                      <span className="min-w-0">
                        <span className="block truncate text-[12.5px] font-semibold">
                          {itemName(item)}
                        </span>
                        <span className="block text-[11.5px] text-[var(--w-mute)]">
                          {m.world_level_label({ level: item.level! })}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
