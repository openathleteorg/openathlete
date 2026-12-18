import { useWorldProgressQuery } from '@/api/world/world.hooks';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import * as Dialog from '@radix-ui/react-dialog';

import {
  SPARKS_PER_MINUTE_AT_FTP,
  WORLD_ROUTE_LENGTHS,
  routeBadgeSparks,
} from '@openathlete/shared';

import type { IslandRoute } from '../../island/routes';
import { nextGoal } from '../../progress/shop';
import { routeLength } from '../../route/route';
import { formatKm } from '../format';
import { Chip, WorldButton } from '../kit';
import { CloseIcon } from '../kit/icons';
import { routeKind, routeName, routeTone } from '../route-name';
import { BadgeMedal } from './badge-medal';
import { itemName } from './item-labels';
import { ItemThumb } from './item-thumb';
import { SparkIcon } from './spark';
import { useBadges } from './use-badges';
import { useRolling } from './use-rolling';
import { LevelRing, WeekCard } from './week-progress';

/** What a badge pays, from the shortest route to the longest: "100–600" */
const BADGE_SPARKS = (() => {
  const worth = Object.keys(WORLD_ROUTE_LENGTHS).map(routeBadgeSparks);
  return `${Math.min(...worth)}–${Math.max(...worth)}`;
})();

/**
 * The hub's progress, above the cards: the Sparks and the next thing to
 * save for, its bar filling, how many minutes of riding it is away; the
 * badges won out of all, their medals in a row. Each opens its panel
 */
export function HubProgress({
  routes,
  onShop,
  onBadges,
  onWeek,
}: {
  routes: IslandRoute[];
  onShop: () => void;
  onBadges: () => void;
  onWeek: () => void;
}) {
  const { data: progress } = useWorldProgressQuery();
  const badges = useBadges();
  const balance = useRolling(progress?.sparks ?? 0, 900);
  if (!progress) return null;
  const goal = nextGoal(new Set(progress.owned), progress.level.level);
  const left = goal ? Math.max(0, goal.price - progress.sparks) : 0;
  const share = goal ? Math.min(1, progress.sparks / goal.price) : 1;
  return (
    <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)]">
      <button
        type="button"
        onClick={onShop}
        className="w-panel group flex items-center gap-3 rounded-[18px] p-3 text-left transition-transform hover:-translate-y-px active:scale-[0.99]"
        title={m.world_sparks_explain({ rate: SPARKS_PER_MINUTE_AT_FTP })}
      >
        <LevelRing level={progress.level} lifetime={progress.lifetime} />
        <span className="w-display flex shrink-0 items-center gap-1.5 text-[22px] font-bold tabular-nums">
          <SparkIcon className="w-spark-spin size-[1.1em]" />
          {balance.toLocaleString()}
          <span className="sr-only">{m.world_sparks()}</span>
        </span>
        <span className="h-9 w-px shrink-0 bg-[var(--w-line)]" aria-hidden />
        {goal ? (
          <span className="grid min-w-0 flex-1 gap-1">
            <span className="flex items-center gap-2">
              <ItemThumb item={goal} />
              <span className="min-w-0">
                <span className="w-label block text-[var(--w-mute)]">
                  {m.world_goal()}
                </span>
                <span className="block truncate text-[13.5px] font-semibold">
                  {itemName(goal)}
                </span>
              </span>
            </span>
            <span
              className="relative h-2 overflow-hidden rounded-full bg-[rgb(238_242_255/0.12)]"
              aria-hidden
            >
              <span
                className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#4cffa9] to-[#6ec1fc] transition-[width] duration-700"
                style={{ width: `${share * 100}%` }}
              />
            </span>
            <span
              className={cn(
                'text-[12px] tabular-nums',
                left === 0
                  ? 'font-bold text-[var(--w-mint)]'
                  : 'text-[var(--w-mute)]',
              )}
            >
              {left === 0
                ? m.world_goal_ready()
                : m.world_goal_left({
                    sparks: left.toLocaleString(),
                    minutes: Math.ceil(left / SPARKS_PER_MINUTE_AT_FTP),
                  })}
            </span>
          </span>
        ) : (
          <span className="text-[13.5px] text-[var(--w-text-soft)]">
            {m.world_goal_all()}
          </span>
        )}
      </button>
      <WeekCard onOpen={onWeek} />
      <button
        type="button"
        onClick={onBadges}
        className="w-panel flex items-center gap-3 rounded-[18px] p-3 text-left transition-transform hover:-translate-y-px active:scale-[0.99]"
      >
        <span className="flex shrink-0 -space-x-3">
          {routes.slice(0, 5).map((route) => (
            <BadgeMedal
              key={route.id}
              kind={route.definition.kind}
              won={badges.has(route.definition.id)}
              className="w-9"
            />
          ))}
        </span>
        <span className="min-w-0">
          <span className="w-label block text-[var(--w-mute)]">
            {m.world_badges()}
          </span>
          <span className="w-display block text-[18px] font-bold tabular-nums">
            {m.world_badges_count({
              won: routes.filter((r) => badges.has(r.definition.id)).length,
              total: routes.length,
            })}
          </span>
        </span>
      </button>
    </div>
  );
}

/**
 * Every route's badge: won ones in colour with the day they were won,
 * the others greyed with the way to win them, and a button to ride it
 */
export function BadgesPanel({
  open,
  onOpenChange,
  container,
  routes,
  onRide,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  container: HTMLElement | null;
  routes: IslandRoute[];
  /** Picks the route, to ride it next */
  onRide: (routeId: string) => void;
}) {
  const badges = useBadges();
  const won = routes.filter((r) => badges.has(r.definition.id)).length;
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal container={container}>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgb(5_12_52/0.6)]" />
        <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto flex h-[min(90dvh,720px)] w-full max-w-[860px] flex-col overflow-hidden rounded-t-[24px] bg-[var(--w-ink)] text-[var(--w-text)] outline-none md:top-1/2 md:bottom-auto md:-translate-y-1/2 md:rounded-[24px]">
          <header className="flex items-center gap-3 border-b border-[var(--w-line)] px-6 py-4">
            <div className="min-w-0">
              <Dialog.Title className="w-display text-xl font-bold">
                {m.world_badges()}{' '}
                <span className="text-[var(--w-mute)] tabular-nums">
                  {won}/{routes.length}
                </span>
              </Dialog.Title>
              <Dialog.Description className="text-[13px] text-[var(--w-mute)]">
                {m.world_badges_detail({ sparks: BADGE_SPARKS })}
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
          <ul className="grid min-h-0 flex-1 grid-cols-2 content-start gap-3 overflow-y-auto p-4 sm:grid-cols-3 md:grid-cols-4">
            {routes.map((route) => {
              const earned = badges.get(route.definition.id);
              return (
                <li
                  key={route.id}
                  className="flex flex-col items-center gap-1.5 rounded-[16px] bg-[var(--w-surface)] p-4 text-center"
                >
                  <BadgeMedal
                    kind={route.definition.kind}
                    won={!!earned}
                    className="w-20"
                  />
                  <Chip tone={routeTone(route)}>{routeKind(route)}</Chip>
                  <span className="w-display text-[15px] leading-tight font-bold">
                    {routeName(route)}
                  </span>
                  <span className="text-[12px] text-[var(--w-mute)] tabular-nums">
                    {formatKm(routeLength(route), 1)} km · +
                    {Math.round(route.ascentM)} m
                  </span>
                  {earned ? (
                    <span className="mt-auto text-[12px] font-semibold text-[var(--w-mint)]">
                      {m.world_badge_won()} ·{' '}
                      {new Date(earned).toLocaleDateString(undefined, {
                        day: 'numeric',
                        month: 'short',
                      })}
                    </span>
                  ) : (
                    <WorldButton
                      variant="secondary"
                      size="sm"
                      className="mt-auto"
                      title={m.world_badge_locked()}
                      onClick={() => {
                        onRide(route.id);
                        onOpenChange(false);
                      }}
                    >
                      {m.world_ride()}
                    </WorldButton>
                  )}
                </li>
              );
            })}
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
