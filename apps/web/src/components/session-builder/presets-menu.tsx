import {
  useCreateWorkoutBlockMutation,
  useDeleteWorkoutBlockMutation,
  useRenameWorkoutBlockMutation,
  useWorkoutBlocksQuery,
} from '@/api/workout-block';
import { ConfirmAction } from '@/components/confirm-action/confirm-action';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { m } from '@/paraglide/messages';
import { BookmarkPlus, LayoutTemplate, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import type {
  CreateWorkoutStepDto,
  WorkoutBlockDto,
} from '@openathlete/shared';

import { BlockNameDialog } from './block-name-dialog';
import { blockStepsFor } from './block-steps';
import { parseLines } from './line-parse';
import { describeSteps } from './quick-add-text';
import { quickTemplates } from './templates';
import type { BuilderEnv } from './use-builder-env';

interface PresetsMenuProps {
  env: BuilderEnv;
  /** Adds steps; `explicit` keeps their types whatever their place */
  onAdd: (steps: CreateWorkoutStepDto[], explicit?: boolean) => void;
  /** Saves the whole session as a block; absent while it is empty */
  onSaveSession?: () => void;
  /** The steps being saved as a block, waiting for a name */
  saving: CreateWorkoutStepDto[] | null;
  onSavingDone: () => void;
}

const failed = () => toast.error(m.builder_block_failed());

/** The classic blocks of the sport, and those the user saved */
export function PresetsMenu({
  env,
  onAdd,
  onSaveSession,
  saving,
  onSavingDone,
}: PresetsMenuProps) {
  const { data: saved } = useWorkoutBlocksQuery();
  const [renaming, setRenaming] = useState<WorkoutBlockDto | null>(null);
  const [deleting, setDeleting] = useState<WorkoutBlockDto | null>(null);
  const create = useCreateWorkoutBlockMutation({
    onSuccess: () => {
      toast.success(m.builder_block_saved());
      onSavingDone();
    },
    onError: failed,
  });
  const rename = useRenameWorkoutBlockMutation({
    onSuccess: () => setRenaming(null),
    onError: failed,
  });
  const remove = useDeleteWorkoutBlockMutation({
    onSuccess: () => setDeleting(null),
    onError: failed,
  });

  const templates = quickTemplates(env.sport);
  const classics = templates.filter(
    (template) =>
      !parseLines(template.text, env).issues.some(
        (issue) => issue.severity === 'error',
      ),
  );
  // A block is offered where the presets of its sport are
  const blocks = (saved ?? []).filter(
    (block) => quickTemplates(block.sport) === templates,
  );

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={m.builder_templates()}
            data-presets
          >
            <LayoutTemplate />
            <span className="hidden sm:inline">{m.builder_templates()}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuLabel>{m.builder_blocks_mine()}</DropdownMenuLabel>
          {blocks.map((block) => (
            <div
              key={block.workoutBlockId}
              className="flex items-center"
              data-saved-block={block.name}
            >
              <DropdownMenuItem
                onSelect={() => onAdd(blockStepsFor(block.steps, env), true)}
                className="min-w-0 flex-1 flex-col items-start gap-0"
              >
                <span className="max-w-full truncate">{block.name}</span>
                <span className="max-w-full truncate font-mono text-2xs text-muted-foreground">
                  {describeSteps(block.steps, env.unitSystem)}
                </span>
              </DropdownMenuItem>
              <DropdownMenuItem
                aria-label={m.builder_block_rename({ name: block.name })}
                onSelect={() => setRenaming(block)}
                className="shrink-0 justify-center max-md:min-w-11"
              >
                <Pencil />
              </DropdownMenuItem>
              <DropdownMenuItem
                aria-label={m.builder_block_delete({ name: block.name })}
                onSelect={() => setDeleting(block)}
                className="shrink-0 justify-center max-md:min-w-11"
              >
                <Trash2 />
              </DropdownMenuItem>
            </div>
          ))}
          <DropdownMenuItem disabled={!onSaveSession} onSelect={onSaveSession}>
            <BookmarkPlus /> {m.builder_block_save_session()}
          </DropdownMenuItem>
          {classics.length > 0 && <DropdownMenuSeparator />}
          {classics.length > 0 && (
            <DropdownMenuLabel>{m.builder_templates_hint()}</DropdownMenuLabel>
          )}
          {classics.map((template) => (
            <DropdownMenuItem
              key={template.text}
              onSelect={() => onAdd(parseLines(template.text, env).steps)}
              className="flex-col items-start gap-0"
            >
              <span>{template.label()}</span>
              <span className="font-mono text-2xs text-muted-foreground">
                {template.text.replace(/\n/g, ' ; ')}
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {saving && (
        <BlockNameDialog
          title={m.builder_block_save()}
          initialName={
            (saving.length === 1 && saving[0].name) ||
            describeSteps(saving, env.unitSystem).slice(0, 80)
          }
          isLoading={create.isPending}
          onSubmit={(name) =>
            create.mutate({ name, sport: env.sport, steps: saving })
          }
          onClose={onSavingDone}
        />
      )}
      {renaming && (
        <BlockNameDialog
          title={m.builder_block_rename({ name: renaming.name })}
          initialName={renaming.name}
          isLoading={rename.isPending}
          onSubmit={(name) =>
            rename.mutate({ id: renaming.workoutBlockId, body: { name } })
          }
          onClose={() => setRenaming(null)}
        />
      )}
      {deleting && (
        <ConfirmAction
          open
          onClose={() => setDeleting(null)}
          onConfirm={() => remove.mutate(deleting.workoutBlockId)}
          title={m.builder_block_delete({ name: deleting.name })}
          message={m.builder_block_delete_message()}
          confirmText={m.builder_delete()}
          isLoading={remove.isPending}
        />
      )}
    </>
  );
}
