import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import * as Dialog from '@radix-ui/react-dialog';

import type { IslandRoute } from '../island/routes';
import { routeLength } from '../route/route';
import { formatKm } from './format';
import { RouteSilhouette } from './hub-screen';
import { Chip, WorldButton } from './kit';
import { CheckIcon, CloseIcon } from './kit/icons';
import { BadgeMedal } from './progress/badge-medal';
import { useBadges } from './progress/use-badges';
import { routeKind, routeName, routeTone } from './route-name';

/**
 * Every route of the island, by what it is for: flat loops for ERG
 * sessions, rolling roads, the cols, the long days, the gravel trail.
 */
export function RoutePicker({
  open,
  onOpenChange,
  container,
  routes,
  selected,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  container: HTMLElement | null;
  routes: IslandRoute[];
  selected: string;
  onSelect: (id: string) => void;
}) {
  const badges = useBadges();
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal container={container}>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgb(5_12_52/0.6)]" />
        <Dialog.Content
          className="fixed inset-x-0 bottom-0 z-50 mx-auto flex h-[min(90dvh,720px)] w-full max-w-[860px] flex-col overflow-hidden rounded-t-[24px] bg-[var(--w-ink)] text-[var(--w-text)] outline-none md:top-1/2 md:bottom-auto md:-translate-y-1/2 md:rounded-[24px]"
          aria-describedby={undefined}
        >
          <header className="flex items-center gap-3 border-b border-[var(--w-line)] px-6 py-4">
            <Dialog.Title className="w-display text-xl font-bold">
              {m.world_route_pick()}
            </Dialog.Title>
            <Dialog.Close asChild>
              <WorldButton
                variant="secondary"
                size="sm"
                icon
                className="ml-auto"
                aria-label={m.world_close()}
              >
                <CloseIcon />
              </WorldButton>
            </Dialog.Close>
          </header>
          <ul
            className="grid min-h-0 flex-1 gap-2 overflow-y-auto p-4 sm:grid-cols-2"
            role="listbox"
            aria-label={m.world_route_pick()}
          >
            {routes.map((route) => {
              const active = route.id === selected;
              return (
                <li key={route.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      onSelect(route.id);
                      onOpenChange(false);
                    }}
                    className={cn(
                      'grid w-full gap-1.5 rounded-[16px] bg-[var(--w-surface)] p-4 text-left transition-colors hover:bg-[var(--w-surface-2)]',
                      active && 'outline-2 outline-[var(--w-mint)]',
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <Chip tone={routeTone(route)}>{routeKind(route)}</Chip>
                      {active && (
                        <CheckIcon className="size-5 text-[var(--w-mint)]" />
                      )}
                      {/* Its badge: won, or still to win */}
                      <BadgeMedal
                        kind={route.definition.kind}
                        won={badges.has(route.definition.id)}
                        className="ml-auto w-7"
                      />
                    </span>
                    <span className="w-display text-lg font-bold">
                      {routeName(route)}
                    </span>
                    <span className="text-[13px] text-[var(--w-mute)] tabular-nums">
                      {formatKm(routeLength(route), 1)} km · +
                      {Math.round(route.ascentM)} m ·{' '}
                      {m.world_route_max_grade({
                        grade: (route.maxGrade * 100).toFixed(1),
                      })}
                    </span>
                    <RouteSilhouette
                      route={route}
                      className="mt-1 h-9 w-full"
                    />
                  </button>
                </li>
              );
            })}
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
