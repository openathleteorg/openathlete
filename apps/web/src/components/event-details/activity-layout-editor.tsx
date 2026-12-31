import { Button } from '@/components/ui/button';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import {
  DndContext,
  DragEndEvent,
  KeyboardSensor,
  Modifier,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, RotateCcw } from 'lucide-react';
import type { ReactNode } from 'react';

import type { ActivityLayoutSection } from '@openathlete/shared';

/** The list has one column: a card pulled sideways would only leave the page */
const verticalOnly: Modifier = ({ transform }) => ({ ...transform, x: 0 });

function sectionLabel(section: ActivityLayoutSection): string {
  switch (section) {
    case 'plan':
      return m.activity_layout_plan();
    case 'aiSummary':
      return m.activity_ai_summary_title();
    case 'statistics':
      return m.statistics();
    case 'strength':
      return m.player_log_title();
    case 'map':
      return m.activity_layout_map();
    case 'charts':
      return m.activity_charts_title();
    case 'laps':
      return m.activity_laps_title();
    case 'zones':
      return m.activity_zones_title();
    case 'decoupling':
      return m.activity_decoupling_title();
    case 'feedback':
      return m.activity_layout_feedback();
    case 'records':
      return m.activity_best_efforts_title();
    case 'corrections':
      return m.activity_corrections_title();
    case 'recording':
      return m.activity_layout_recording();
    case 'comments':
      return m.event_comments_title();
  }
}

/** One section to place: its name to drag, and the top of what it shows */
function SortableSection({
  section,
  children,
}: {
  section: ActivityLayoutSection;
  children: ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: section });
  const label = sectionLabel(section);

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        'relative overflow-hidden rounded-xl border bg-card',
        isDragging && 'z-10 shadow-lg ring-2 ring-primary',
      )}
      data-layout-section={section}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        className="flex min-h-11 w-full cursor-grab touch-none items-center gap-2 px-3 text-left text-sm font-medium hover:bg-secondary active:cursor-grabbing"
        {...attributes}
        {...listeners}
        aria-label={m.activity_layout_move({ section: label })}
      >
        <GripVertical className="size-4 shrink-0 text-muted-foreground" />
        {label}
      </button>
      {/* A preview to recognise the section by, not one to use: at half its
          size, so that the whole list stays short to drag across. A card may
          find it has nothing to show, which only its empty box tells. */}
      <div
        inert
        className="peer max-h-40 overflow-hidden border-t px-6 pt-4 [zoom:0.5] [mask-image:linear-gradient(to_bottom,black_60%,transparent)] empty:hidden"
      >
        {children}
      </div>
      <p className="hidden px-3 pb-3 pl-9 text-xs text-muted-foreground peer-empty:block">
        {m.activity_layout_absent()}
      </p>
    </li>
  );
}

/**
 * Puts the sections of an activity in another order. All of them are listed,
 * even those this activity lacks: the order goes for every activity.
 */
export function ActivityLayoutEditor({
  order,
  content,
  onChange,
  onReset,
  onDone,
}: {
  order: ActivityLayoutSection[];
  content: Record<ActivityLayoutSection, ReactNode>;
  onChange: (order: ActivityLayoutSection[]) => void;
  onReset: () => void;
  onDone: () => void;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = order.findIndex((section) => section === active.id);
    const to = order.findIndex((section) => section === over.id);
    if (from < 0 || to < 0) return;
    onChange(arrayMove(order, from, to));
  };

  return (
    <div className="col-span-2 space-y-3" data-activity-layout-editor>
      <div className="sticky top-0 z-20 flex flex-wrap items-center gap-2 rounded-xl border bg-background p-3 shadow-sm">
        <p className="min-w-48 flex-1 text-sm text-muted-foreground">
          {m.activity_layout_hint()}
        </p>
        <Button variant="outline" size="sm" onClick={onReset}>
          <RotateCcw />
          {m.activity_layout_reset()}
        </Button>
        <Button size="sm" onClick={onDone}>
          {m.activity_layout_finish()}
        </Button>
      </div>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[verticalOnly]}
        onDragEnd={onDragEnd}
      >
        <SortableContext items={order} strategy={verticalListSortingStrategy}>
          <ol className="space-y-2">
            {order.map((section) => (
              <SortableSection key={section} section={section}>
                {content[section]}
              </SortableSection>
            ))}
          </ol>
        </SortableContext>
      </DndContext>
    </div>
  );
}
