import { useRequestMigrationHelpMutation } from '@/api/migration';
import { Button } from '@/components/ui/button';
import { ChoiceChip } from '@/components/ui/choice-chip';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { m } from '@/paraglide/messages';
import { TOOL_LABELS } from '@/utils/coach-tool';
import { toast } from 'sonner';

import { COACH_CURRENT_TOOLS, CoachCurrentTool } from '@openathlete/shared';

import {
  type MigrationHelpDraftFields,
  useMigrationHelpDraft,
} from './use-migration-help-draft';

/** What the team needs to prepare the move: the rest goes by email */
export function MigrationHelpFields({
  tool,
  athleteCount,
  hasExport,
  onChange,
}: MigrationHelpDraftFields) {
  return (
    <>
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">{m.onboarding_help_tool()}</p>
        <div className="flex flex-wrap gap-2" role="group">
          {COACH_CURRENT_TOOLS.map((item) => (
            <ChoiceChip
              key={item}
              label={TOOL_LABELS[item]()}
              selected={tool === item}
              onToggle={() => onChange({ tool: item })}
            />
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="migration-help-athletes">
          {m.onboarding_help_athletes()}
        </Label>
        <Input
          id="migration-help-athletes"
          type="number"
          inputMode="numeric"
          min={1}
          max={1000}
          value={athleteCount}
          onChange={(event) => onChange({ athleteCount: event.target.value })}
          className="h-11 w-32"
        />
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">{m.onboarding_help_export()}</p>
        <div className="flex flex-wrap gap-2" role="group">
          <ChoiceChip
            label={m.onboarding_help_export_yes()}
            selected={hasExport === true}
            onToggle={() => onChange({ hasExport: true })}
          />
          <ChoiceChip
            label={m.onboarding_help_export_no()}
            selected={hasExport === false}
            onToggle={() => onChange({ hasExport: false })}
          />
        </div>
      </div>
    </>
  );
}

/** The help form of the onboarding, opened from the coach dashboard */
export function MigrationHelpDialog({
  open,
  onClose,
  defaultTool,
  source,
}: {
  open: boolean;
  onClose: () => void;
  defaultTool: CoachCurrentTool | null;
  /** Where it was opened, for migration_help_requested */
  source: string;
}) {
  const { request, fields } = useMigrationHelpDraft(defaultTool);
  const send = useRequestMigrationHelpMutation();
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-lg" data-migration-help-dialog>
        <DialogHeader>
          <DialogTitle>{m.onboarding_help_title()}</DialogTitle>
          <DialogDescription>{m.onboarding_help_subtitle()}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-5">
          <MigrationHelpFields {...fields} />
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" className="max-md:h-11" onClick={onClose}>
            {m.cancel()}
          </Button>
          <Button
            className="max-md:h-11"
            disabled={!request || send.isPending}
            isLoading={send.isPending}
            onClick={() =>
              request &&
              send.mutate(
                { ...request, source },
                {
                  onSuccess: () => {
                    toast.success(m.onboarding_help_sent());
                    onClose();
                  },
                  onError: () => toast.error(m.onboarding_error()),
                },
              )
            }
          >
            {m.onboarding_help_send()}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
