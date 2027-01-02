import { PeriodSportIcons } from '@/components/calendar/period-sport-icons';
import { isPlannedEvent } from '@/components/calendar/utils/compliance';
import {
  cycleBackground,
  cycleKindIcon,
  cycleKindLabel,
} from '@/components/calendar/utils/cycle-kind';
import { periodsAgainst } from '@/components/calendar/utils/unavailability';
import { DialogEventType } from '@/components/create-event-dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getDateLocale } from '@/utils/locales';
import { cn } from '@/utils/shadcn';
import { useDroppable } from '@dnd-kit/core';
import { Activity, Award, FileText, Plus, StickyNote } from 'lucide-react';

import { CYCLE_KIND, Cycle, EVENT_TYPE, Event } from '@openathlete/shared';

import { BoardCell, dayKey, dropOf } from './board';
import { BoardAction } from './board-dialogs';
import { BoardSession } from './board-session';

/** One day of one athlete */
export function BoardDay({
  athlete,
  day,
  events,
  periods,
  onAction,
}: {
  athlete: { athleteId: number; name: string };
  day: Date;
  events: Event[];
  /** What limits the athlete's training that day, if anything */
  periods: Cycle[];
  onAction: (action: BoardAction) => void;
}) {
  const { athleteId } = athlete;
  const cell: BoardCell = { athleteId, day: dayKey(day) };
  const { setNodeRef, isOver, active } = useDroppable({
    id: `${athleteId}/${cell.day}`,
    data: { cell },
  });
  const dragged = active?.data.current?.event as Event | undefined;
  const target = isOver && !!dragged && dropOf(dragged, cell) !== null;
  const against =
    target &&
    isPlannedEvent(dragged) &&
    periodsAgainst({ athleteId, startDate: day, sport: dragged.sport }, periods)
      .length > 0;
  const create = (type: DialogEventType) => () =>
    onAction({ kind: 'create', athleteId, date: day, type });

  return (
    <div
      ref={setNodeRef}
      className={cn(
        'group/cell flex min-w-0 flex-col gap-1 border-l p-1.5',
        periods.length > 0 && 'bg-muted/60',
        target &&
          (against
            ? 'bg-amber-500/15 ring-2 ring-amber-500 ring-inset'
            : 'bg-primary/10 ring-2 ring-primary ring-inset'),
      )}
      data-board-cell={`${athleteId}/${cell.day}`}
    >
      {periods.map((period) => {
        const kind = period.kind as CYCLE_KIND;
        const KindIcon = cycleKindIcon[kind];
        return (
          <div
            key={period.cycleId}
            className="flex h-5 items-center gap-1 rounded-md px-1.5 text-xs font-semibold text-white"
            style={{ background: cycleBackground(period) }}
            title={`${cycleKindLabel[kind]()}: ${period.name}`}
            data-board-unavailable={kind}
          >
            <KindIcon aria-hidden className="size-3 shrink-0" />
            <span className="sr-only">{cycleKindLabel[kind]()}:</span>
            <span className="truncate">{period.name}</span>
            <span className="ml-auto">
              <PeriodSportIcons cycle={period} max={2} onBar />
            </span>
          </div>
        );
      })}
      {events.map((event) => (
        <BoardSession
          key={event.eventId}
          event={event}
          onOpen={() =>
            onAction({ kind: 'open', athleteId, eventId: event.eventId })
          }
        />
      ))}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="h-11 w-full text-muted-foreground md:h-7 md:opacity-0 md:group-hover/cell:opacity-100 md:focus-visible:opacity-100 md:data-[state=open]:opacity-100"
            aria-label={m.side_by_side_add({
              athlete: athlete.name,
              date: day.toLocaleDateString(getDateLocale(getLocale()), {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              }),
            })}
          >
            <Plus className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={create(EVENT_TYPE.TRAINING)}>
            <Activity className="size-4" />
            {m.plan_a_training()}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() =>
              onAction({ kind: 'template', athleteId, date: day })
            }
          >
            <FileText className="size-4" />
            {m.set_a_template()}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={create(EVENT_TYPE.COMPETITION)}>
            <Award className="size-4" />
            {m.plan_a_competition()}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={create(EVENT_TYPE.NOTE)}>
            <StickyNote className="size-4" />
            {m.plan_a_note()}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
