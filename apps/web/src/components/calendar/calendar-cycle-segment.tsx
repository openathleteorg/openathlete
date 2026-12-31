import { useDeleteCycleMutation } from '@/api/cycle';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import { Edit2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { CYCLE_KIND } from '@openathlete/shared';

import { ConfirmAction } from '../confirm-action';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from '../ui/context-menu';
import { useCalendarContext } from './hooks/use-calendar-context';
import { PeriodSportIcons } from './period-sport-icons';
import { CycleDaySegment } from './utils/cycle-day-layout';
import {
  cycleBackground,
  cycleKindIcon,
  isUnavailableKind,
  possibleSportsText,
} from './utils/cycle-kind';

interface P {
  segment: CycleDaySegment;
}

export function CalendarCycleSegment({ segment }: P) {
  const { cycleResize, setCycleResize, viewCycle, editCycle } =
    useCalendarContext();
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const deleteCycleMutation = useDeleteCycleMutation({
    onSuccess: () => {
      toast.success(m.cycle_deleted_successfully());
      setDeleteDialogOpen(false);
    },
    onError: () => {
      toast.error(m.failed_to_delete_cycle());
    },
  });

  // Determine border radius and margins based on position in cycle
  let roundedClass = '';
  let leftOffset = '0px';
  let rightOffset = '0px';

  if (segment.isStart && segment.isEnd) {
    // Single day cycle - has margins on both sides
    roundedClass = 'rounded-md';
    leftOffset = '4px';
    rightOffset = '4px';
  } else if (segment.isStart) {
    // First day - rounded left, margin left only
    roundedClass = 'rounded-l-md';
    leftOffset = '4px';
  } else if (segment.isEnd) {
    // Last day - rounded right, margin right only
    roundedClass = 'rounded-r-md';
    rightOffset = '4px';
  }
  // Middle days: no rounded corners, no margins (spans full width)

  // Calculate vertical positioning based on row index
  const topOffset = segment.rowIndex * 22; // 20px height + 2px gap

  const handleStartResize = (e: React.MouseEvent) => {
    e.stopPropagation();
    const originalStart = new Date(segment.cycle.startDate);
    const originalEnd = new Date(segment.cycle.endDate);
    setCycleResize({
      cycleId: segment.cycle.cycleId,
      edge: 'start',
      originalStart,
      originalEnd,
      currentStart: originalStart,
      currentEnd: originalEnd,
    });
  };

  const handleEndResize = (e: React.MouseEvent) => {
    e.stopPropagation();
    const originalStart = new Date(segment.cycle.startDate);
    const originalEnd = new Date(segment.cycle.endDate);
    setCycleResize({
      cycleId: segment.cycle.cycleId,
      edge: 'end',
      originalStart,
      originalEnd,
      currentStart: originalStart,
      currentEnd: originalEnd,
    });
  };

  const isResizing = cycleResize?.cycleId === segment.cycle.cycleId;
  const unavailable = isUnavailableKind(segment.cycle.kind);
  const KindIcon = cycleKindIcon[segment.cycle.kind as CYCLE_KIND];

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          data-cycle-segment="true"
          className={cn(
            'absolute h-5 text-xs font-semibold text-white flex items-center px-1.5 overflow-hidden cursor-pointer select-none group',
            'hover:brightness-110 transition-all',
            roundedClass,
          )}
          style={{
            background: cycleBackground(segment.cycle),
            top: `${topOffset}px`,
            left: leftOffset,
            right: rightOffset,
          }}
          title={[
            segment.cycle.name,
            possibleSportsText(segment.cycle),
            segment.cycle.description,
          ]
            .filter(Boolean)
            .join('\n')}
          onClick={(e) => {
            e.stopPropagation();
            viewCycle(segment.cycle.cycleId);
          }}
        >
          {/* Left resize handle */}
          {segment.isStart && (
            <div
              className={cn(
                'absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize z-10',
                'hover:bg-white/30 transition-colors',
                isResizing && cycleResize.edge === 'start' ? 'bg-white/30' : '',
              )}
              onMouseDown={handleStartResize}
              onClick={(e) => e.stopPropagation()}
            />
          )}

          {/* Cycle name */}
          {segment.isStart && (
            <span className="flex min-w-0 items-center gap-1 pointer-events-none">
              {unavailable && (
                <KindIcon aria-hidden className="size-3 shrink-0" />
              )}
              <span className="truncate">{segment.cycle.name}</span>
            </span>
          )}

          {/* Once per calendar row, clear of the name on longer periods */}
          {segment.isRowEnd && (
            <span className="ml-auto shrink-0 pl-1 pointer-events-none">
              <PeriodSportIcons
                cycle={segment.cycle}
                max={segment.isStart ? 1 : 3}
                onBar
              />
            </span>
          )}

          {/* Right resize handle */}
          {segment.isEnd && (
            <div
              className={cn(
                'absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize z-10',
                'hover:bg-white/30 transition-colors',
                isResizing && cycleResize.edge === 'end' ? 'bg-white/30' : '',
              )}
              onMouseDown={handleEndResize}
              onClick={(e) => e.stopPropagation()}
            />
          )}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem
          onClick={(e) => {
            e.stopPropagation();
            editCycle(segment.cycle.cycleId);
          }}
        >
          <Edit2 className="w-4 h-4 mr-2" />
          {m.edit()}
        </ContextMenuItem>
        <ContextMenuItem
          onClick={(e) => {
            e.stopPropagation();
            setDeleteDialogOpen(true);
          }}
        >
          <Trash2 className="w-4 h-4 mr-2" />
          {m.delete_()}
        </ContextMenuItem>
      </ContextMenuContent>

      <ConfirmAction
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        onConfirm={() => {
          deleteCycleMutation.mutate(segment.cycle.cycleId);
        }}
        title={m.delete_cycle()}
        message={m.confirm_delete_cycle({ cycleName: segment.cycle.name })}
        isLoading={deleteCycleMutation.isPending}
      />
    </ContextMenu>
  );
}
