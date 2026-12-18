import { useImportPlan } from '@/api/seo-plan';
import { AthletePicker } from '@/components/clubs/athlete-picker';
import { useCoachedAthletes } from '@/components/clubs/use-coached-athletes';
import { toastMissingTargets } from '@/components/missing-targets/toast-missing-targets';
import { useAuthContext } from '@/contexts/auth';
import { useSpaceContext } from '@/contexts/space';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { cn } from '@/utils/shadcn';
import { zodResolver } from '@hookform/resolvers/zod';
import { CalendarDays, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import { ImportPlanDto } from '@openathlete/shared';

import { FormProvider, RHFDatePicker } from '../hook-form';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';

const importPlanFormSchema = z.object({
  startDate: z.coerce.date({
    required_error: m.start_date_required(),
  }),
});

type ImportPlanFormValues = z.infer<typeof importPlanFormSchema>;

type Target = 'me' | 'athletes';

interface ImportPlanDialogProps {
  open: boolean;
  onClose: () => void;
  planToken: string;
  planName?: string;
  /** The plan's length, to show the days it covers */
  planWeeks?: number;
}

/**
 * Imports a plan from the website into the user's calendar or, for a coach,
 * into the calendars of the athletes they pick, all from the same day.
 */
export function ImportPlanDialog({
  open,
  onClose,
  planToken,
  planName,
  planWeeks,
}: ImportPlanDialogProps) {
  const { user } = useAuthContext();
  const { space } = useSpaceContext();
  const athletes = useCoachedAthletes();
  const hasOwnCalendar = !!user?.athlete;
  const canPickAthletes = athletes.length > 0;
  // Chosen once the user clicks; until then, follows the space they are in
  const [chosenTarget, setChosenTarget] = useState<Target | null>(null);
  const target: Target =
    chosenTarget ??
    (canPickAthletes && (space === 'COACH' || !hasOwnCalendar)
      ? 'athletes'
      : 'me');
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const methods = useForm<ImportPlanFormValues>({
    resolver: zodResolver(importPlanFormSchema),
    defaultValues: {
      startDate: new Date(),
    },
  });

  const importPlanMutation = useImportPlan({
    onSuccess: (data) => {
      toast.success(
        target === 'athletes'
          ? m.import_plan_for_athletes_done({
              planName: data.name,
              count: data.trainingPlanIds.length,
            })
          : m.training_plan_imported_successfully({ planName: data.name }),
      );
      methods.reset();
      // Close dialog after a short delay to allow toast to show
      setTimeout(() => {
        onClose();
      }, 100);
    },
    onError: (error) => {
      console.error('Failed to import plan:', error);
      if (!toastMissingTargets(error)) {
        toast.error(m.failed_to_import_training_plan());
      }
    },
  });

  const { handleSubmit, watch } = methods;
  const startDate = new Date(watch('startDate'));

  const onSubmit = handleSubmit((data: ImportPlanFormValues) => {
    // RHFDatePicker stores date as ISO string, convert to Date
    const startDate = new Date(data.startDate);
    if (isNaN(startDate.getTime())) {
      toast.error(m.failed_to_import_training_plan());
      return;
    }
    if (target === 'athletes' && selected.size === 0) return;

    const importData: ImportPlanDto = {
      planToken,
      startDate,
      ...(target === 'athletes' && { athleteIds: [...selected] }),
    };
    importPlanMutation.mutate(importData);
  });

  // Reset form when dialog opens
  useEffect(() => {
    if (open) {
      methods.reset({
        startDate: new Date(),
      });
      setChosenTarget(null);
      setSelected(new Set());
    }
  }, [open, methods]);

  const day = (date: Date) =>
    date.toLocaleDateString(getLocale(), {
      weekday: 'short',
      day: 'numeric',
      month: 'long',
    });
  const endDate =
    planWeeks && !isNaN(startDate.getTime())
      ? new Date(
          startDate.getFullYear(),
          startDate.getMonth(),
          startDate.getDate() + planWeeks * 7 - 1,
        )
      : null;

  const targets: Array<{ value: Target; label: string; icon: typeof Users }> = [
    { value: 'me', label: m.import_plan_for_me(), icon: CalendarDays },
    { value: 'athletes', label: m.import_plan_for_athletes(), icon: Users },
  ];

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg" data-import-plan>
        <DialogHeader>
          <DialogTitle>{m.import_training_plan()}</DialogTitle>
          {planName && (
            <DialogDescription>
              {m.importing_plan_name({ planName })}
            </DialogDescription>
          )}
        </DialogHeader>
        <FormProvider
          methods={methods}
          onSubmit={onSubmit}
          className="flex min-h-0 flex-col gap-4 pt-1"
        >
          {canPickAthletes && hasOwnCalendar && (
            <div className="space-y-2">
              <p className="text-sm font-medium" id="import-plan-target">
                {m.import_plan_for_label()}
              </p>
              <div
                role="radiogroup"
                aria-labelledby="import-plan-target"
                className="grid grid-cols-2 gap-2"
              >
                {targets.map(({ value, label, icon: Icon }) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={target === value}
                    data-import-target={value}
                    onClick={() => setChosenTarget(value)}
                    className={cn(
                      'flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium transition-colors',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      target === value
                        ? 'border-primary bg-primary/10 text-foreground'
                        : 'text-muted-foreground hover:bg-accent',
                    )}
                  >
                    <Icon className="size-4" aria-hidden />
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <RHFDatePicker
              name="startDate"
              label={m.training_plan_start_date()}
              required
              min={new Date()}
            />
            {endDate && (
              <p className="text-xs text-muted-foreground">
                {m.import_plan_dates({
                  weeks: planWeeks!,
                  start: day(startDate),
                  end: day(endDate),
                })}
              </p>
            )}
          </div>

          {target === 'athletes' && (
            <div className="min-h-0 space-y-2 overflow-y-auto">
              <p className="text-xs text-muted-foreground">
                {m.import_plan_athletes_hint()}
              </p>
              <AthletePicker
                athletes={athletes}
                selected={selected}
                onChange={setSelected}
              />
            </div>
          )}

          <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3 md:gap-4 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="flex-1"
            >
              {m.cancel()}
            </Button>
            <Button
              type="submit"
              className="flex-1"
              isLoading={importPlanMutation.isPending}
              disabled={target === 'athletes' && selected.size === 0}
            >
              {target === 'athletes'
                ? m.import_plan_for_athletes_confirm({ count: selected.size })
                : m.import_action()}
            </Button>
          </div>
        </FormProvider>
      </DialogContent>
    </Dialog>
  );
}
