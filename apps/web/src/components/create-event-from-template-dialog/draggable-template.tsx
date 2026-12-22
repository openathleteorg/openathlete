import { useDeleteEventTemplateMutation } from '@/api/event-template';
import { useIsMobile } from '@/hooks/use-mobile';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { sportTypeLabelMap } from '@/utils/label-map/core';
import { templateNeedsEdit } from '@/utils/template-needs-edit';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  AlertTriangle,
  Edit,
  FileText,
  GripVertical,
  MoreHorizontal,
  Share2,
  StickyNote,
  Trash,
  Users,
} from 'lucide-react';
import { useState } from 'react';

import { EventTemplate } from '@openathlete/shared';
import {
  EVENT_TYPE,
  type WorkoutStepDto,
  formatDuration,
  normalizeWorkoutForCreate,
} from '@openathlete/shared';

import { WorkoutMiniProfile } from '../calendar/workout-mini-profile';
import { ConfirmAction } from '../confirm-action';
import { SportIcon } from '../sport-icon/sport-icon';
import { TrainingObjectives } from '../training-objectives';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { DraggableType, getTemplateId } from './dnd-types';

type Props = {
  template: EventTemplate;
  onCreate: () => void;
  onEdit: () => void;
  /** Plans the template for several athletes; absent without athletes */
  onPlanForAthletes?: () => void;
  /** Copies the template into a club's library; absent without one */
  onShareToClub?: () => void;
  /** A club library its assistant uses but does not change */
  readOnly?: boolean;
  depth?: number;
  showUseButton?: boolean;
};

export function DraggableTemplate({
  template,
  onCreate,
  onEdit,
  onPlanForAthletes,
  onShareToClub,
  readOnly = false,
  depth = 0,
  showUseButton = true,
}: Props) {
  const units = useUnits();
  const isMobile = useIsMobile();
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const deleteTemplateMutation = useDeleteEventTemplateMutation();

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
    isOver,
  } = useSortable({
    id: getTemplateId(template),
    data: {
      type: DraggableType.TEMPLATE,
      template,
    },
  });

  const style = {
    transform: isDragging ? undefined : CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.3 : 1,
    marginLeft: `${depth * 24}px`,
  };

  if (!template.event) return null;

  const isCompact = !showUseButton;
  const confirmDelete = (
    <ConfirmAction
      open={deleteDialogOpen}
      onClose={() => setDeleteDialogOpen(false)}
      onConfirm={() => {
        deleteTemplateMutation.mutate(template.eventTemplateId);
        setDeleteDialogOpen(false);
      }}
      title={m.delete_template()}
      message={m.confirm_delete_template()}
      isLoading={deleteTemplateMutation.isPending}
    />
  );

  // On a phone the row is the action, with the shape of the session; what
  // manages the template waits in a menu
  if (isMobile && !isCompact) {
    const { event } = template;
    const training = event.type === EVENT_TYPE.TRAINING ? event : undefined;
    const steps = training?.workout
      ? normalizeWorkoutForCreate({
          steps: training.workout.steps as unknown as Partial<WorkoutStepDto>[],
        }).steps
      : [];
    const facts = [
      training?.goalDuration && formatDuration(training.goalDuration),
      training?.goalDistance &&
        `${units.formatDist(training.goalDistance)} ${units.distanceLabel}`,
    ].filter(Boolean);
    const actions = [
      onPlanForAthletes && {
        label: m.plan_for_athletes_template_action(),
        icon: Users,
        onSelect: onPlanForAthletes,
      },
      onShareToClub && {
        label: m.club_library_share(),
        icon: Share2,
        onSelect: onShareToClub,
      },
      !readOnly && { label: m.edit_template(), icon: Edit, onSelect: onEdit },
      !readOnly && {
        label: m.delete_template(),
        icon: Trash,
        onSelect: () => setDeleteDialogOpen(true),
      },
    ].filter((action) => !!action);
    return (
      <div
        ref={setNodeRef}
        style={{ marginLeft: `${depth * 12}px` }}
        data-template={event.name}
        className="flex items-center rounded-2xl border bg-card"
      >
        <button
          type="button"
          onClick={onCreate}
          className="flex min-h-16 min-w-0 flex-1 items-center gap-3 py-3 pl-3 text-left active:opacity-70"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary">
            {'sport' in event ? (
              <SportIcon sport={event.sport} className="size-5" decorative />
            ) : (
              <StickyNote className="size-5" aria-hidden />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 font-medium">
              <span className="truncate">{event.name}</span>
              {templateNeedsEdit(template) && (
                <AlertTriangle
                  className="size-4 shrink-0 text-oa-warning"
                  role="img"
                  aria-label={m.template_needs_edit()}
                  data-template-needs-edit
                />
              )}
            </span>
            {facts.length > 0 && (
              <span className="block truncate text-sm text-muted-foreground tabular-nums">
                {facts.join(' · ')}
              </span>
            )}
            {steps.length > 0 && (
              <span className="mt-2 block [--background:var(--card)]">
                <WorkoutMiniProfile
                  steps={steps}
                  sport={training?.sport}
                  className="h-6"
                />
              </span>
            )}
          </span>
        </button>
        {actions.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`${m.actions()} ${event.name}`}
              >
                <MoreHorizontal className="size-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {actions.map(({ label, icon: Icon, onSelect }) => (
                <DropdownMenuItem
                  key={label}
                  className="min-h-11"
                  onSelect={onSelect}
                >
                  <Icon />
                  {label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {confirmDelete}
      </div>
    );
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-template={template.event?.name}
      className={`
        group relative flex flex-wrap items-center gap-2 p-2 rounded-lg border bg-card overflow-hidden
        transition-all duration-200
        ${
          isDragging
            ? 'border-dashed border-muted-foreground/30 bg-muted/50'
            : 'border-border hover:border-border/80 hover:shadow-sm'
        }
        ${isOver ? 'border-primary/50 bg-primary/10' : ''}
      `}
    >
      <button
        className="
          cursor-grab active:cursor-grabbing
          hover:bg-muted p-1.5 rounded
          transition-colors opacity-0 group-hover:opacity-100
        "
        {...attributes}
        {...listeners}
        aria-label={m.builder_drag()}
        title={m.builder_drag()}
        data-template-drag
      >
        <GripVertical className="h-4 w-4 text-muted-foreground" />
      </button>

      {isCompact ? (
        template.event.type === EVENT_TYPE.TRAINING ||
        template.event.type === EVENT_TYPE.COMPETITION ? (
          <SportIcon
            sport={template.event.sport}
            className="h-4 w-4 flex-shrink-0"
          />
        ) : (
          <StickyNote className="h-4 w-4 text-muted-foreground flex-shrink-0" />
        )
      ) : (
        <FileText className="h-4 w-4 text-muted-foreground flex-shrink-0" />
      )}

      <div className="flex-1 basis-40 flex flex-wrap items-center gap-x-2 min-w-0 overflow-hidden">
        {/* The actions cover the end of the name on hover: the tooltip keeps it whole */}
        <span
          className="font-medium break-words min-w-0"
          title={template.event?.name}
        >
          {template.event?.name}
        </span>

        {templateNeedsEdit(template) && (
          <span
            role="img"
            aria-label={m.template_needs_edit()}
            title={m.template_needs_edit()}
            className="flex-shrink-0"
            data-template-needs-edit
          >
            <AlertTriangle className="h-4 w-4 text-oa-warning" />
          </span>
        )}

        {template.event.type === EVENT_TYPE.TRAINING && (
          <TrainingObjectives objectives={template.event.objectives} compact />
        )}

        {!isCompact && (
          <>
            {template.event.type === EVENT_TYPE.TRAINING && (
              <div className="flex items-center gap-1 text-sm text-muted-foreground min-w-0 truncate">
                <SportIcon
                  sport={template.event.sport}
                  className="flex-shrink-0"
                />
                <span className="truncate">
                  {sportTypeLabelMap[template.event.sport]}
                </span>
              </div>
            )}

            {template.event.type === EVENT_TYPE.TRAINING &&
              template.event.goalDuration && (
                <span className="text-sm text-muted-foreground truncate min-w-0">
                  {formatDuration(template.event.goalDuration)}
                </span>
              )}

            {template.event.type === EVENT_TYPE.TRAINING &&
              template.event.goalDistance && (
                <span className="text-sm text-muted-foreground truncate min-w-0">
                  {units.formatDist(template.event.goalDistance)}{' '}
                  {units.distanceLabel}
                </span>
              )}
          </>
        )}
      </div>

      {isCompact ? (
        // Over the name on hover; beside it on a touch screen, which has no hover
        <div className="absolute inset-0 flex items-center justify-end gap-1 ml-10 pr-2 bg-gradient-to-l from-card via-card/95 to-transparent opacity-0 group-hover:opacity-100 transition-opacity pointer-coarse:static pointer-coarse:ml-auto pointer-coarse:shrink-0 pointer-coarse:bg-none pointer-coarse:pr-0 pointer-coarse:opacity-100">
          {onPlanForAthletes && (
            <Button
              variant="outline"
              size="icon"
              onClick={onPlanForAthletes}
              aria-label={m.plan_for_athletes_template_action()}
              title={m.plan_for_athletes_template_action()}
              data-template-plan-for-athletes
            >
              <Users className="h-4 w-4" />
            </Button>
          )}
          {onShareToClub && (
            <Button
              variant="outline"
              size="icon"
              onClick={onShareToClub}
              aria-label={m.club_library_share()}
              title={m.club_library_share()}
              data-template-share-to-club
            >
              <Share2 className="h-4 w-4" />
            </Button>
          )}
          {!readOnly && (
            <>
              <Button
                variant="outline"
                size="icon"
                onClick={onEdit}
                aria-label={m.edit_template()}
                title={m.edit_template()}
                data-template-edit
              >
                <Edit className="h-4 w-4" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                onClick={() => setDeleteDialogOpen(true)}
                aria-label={m.delete_template()}
                title={m.delete_template()}
                data-template-delete
              >
                <Trash className="h-4 w-4" />
              </Button>
            </>
          )}
        </div>
      ) : (
        <div className="flex gap-1 flex-shrink-0 ml-auto">
          <Button variant="outline" onClick={onCreate}>
            {m.use()}
          </Button>
          {onPlanForAthletes && (
            <Button
              variant="outline"
              size="icon"
              onClick={onPlanForAthletes}
              aria-label={m.plan_for_athletes_template_action()}
              title={m.plan_for_athletes_template_action()}
              data-template-plan-for-athletes
            >
              <Users className="h-4 w-4" />
            </Button>
          )}
          {onShareToClub && (
            <Button
              variant="outline"
              size="icon"
              onClick={onShareToClub}
              aria-label={m.club_library_share()}
              title={m.club_library_share()}
              data-template-share-to-club
            >
              <Share2 className="h-4 w-4" />
            </Button>
          )}
          {!readOnly && (
            <>
              <Button
                variant="outline"
                size="icon"
                onClick={onEdit}
                aria-label={m.edit_template()}
                title={m.edit_template()}
                data-template-edit
              >
                <Edit className="h-4 w-4" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                onClick={() => setDeleteDialogOpen(true)}
                aria-label={m.delete_template()}
                title={m.delete_template()}
                data-template-delete
              >
                <Trash className="h-4 w-4" />
              </Button>
            </>
          )}
        </div>
      )}

      {confirmDelete}
    </div>
  );
}
