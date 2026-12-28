import {
  type ApplyTrainingPlanBody,
  useApplyTrainingPlanMutation,
  useFollowTrainingPlanApplyJob,
  usePreviewTrainingPlanMutation,
} from '@/api/training-plan';
import { AthletePicker } from '@/components/clubs/athlete-picker';
import { FormProvider, RHFDatePicker } from '@/components/hook-form';
import { RHFSelect } from '@/components/hook-form/rhf-select';
import { toastMissingTargets } from '@/components/missing-targets/toast-missing-targets';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { SelectItem } from '@/components/ui/select';
import { m } from '@/paraglide/messages';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import {
  PLAN_ANCHOR,
  TRAINING_PLAN_APPLY_MAX_TARGETS,
  TRAINING_PLAN_CONFLICT_MODE,
  TrainingPlanTemplateSummary,
} from '@openathlete/shared';

import { type NotApplied, notAppliedOf } from './apply-plan-outcome';
import { ApplyPlanPreview, ApplyPlanPreviewList } from './apply-plan-preview';
import { ApplyPlanProgress, NotAppliedList } from './apply-plan-progress';
import { toDateKey } from './plan-format';
import { type PlanAthlete, usePlanAthletes } from './use-plan-athletes';

const formSchema = z.object({
  athleteIds: z.array(z.number()).min(1).max(TRAINING_PLAN_APPLY_MAX_TARGETS),
  date: z.string().min(1),
  anchor: z.nativeEnum(PLAN_ANCHOR),
  conflictMode: z.enum([
    TRAINING_PLAN_CONFLICT_MODE.KEEP,
    TRAINING_PLAN_CONFLICT_MODE.REPLACE,
  ]),
});

type FormValues = z.infer<typeof formSchema>;

const toBody = (values: FormValues): ApplyTrainingPlanBody => ({
  targets: values.athleteIds.map((athleteId) => ({
    athleteId,
    date: toDateKey(values.date),
  })),
  anchor: values.anchor,
  conflictMode: values.conflictMode,
});

/** A plan being applied in the background, as the dialog shows it */
interface Run {
  total: number;
  done: number;
  notApplied: NotApplied[] | null;
}

interface P {
  plan: TrainingPlanTemplateSummary | null;
  onClose: () => void;
}

/**
 * Puts a library plan on one calendar, or on those of the athletes a coach
 * picks, from a first day or up to a last one. The preview comes first:
 * applying is offered once it is on screen.
 */
export function ApplyPlanDialog({ plan, onClose }: P) {
  const athletes = usePlanAthletes();
  const previewPlan = usePreviewTrainingPlanMutation();
  const applyPlan = useApplyTrainingPlanMutation();
  const followJob = useFollowTrainingPlanApplyJob();
  const methods = useForm<FormValues>({ resolver: zodResolver(formSchema) });
  const [run, setRun] = useState<Run | null>(null);
  // Changes when the dialog opens or closes: a job outlives it, and what the
  // job has to say then goes to a toast
  const opening = useRef(0);
  const canPick = athletes.length > 1;
  const onlyAthlete = canPick ? undefined : athletes[0]?.athleteId;
  const { reset: resetPreview } = previewPlan;

  useEffect(() => {
    opening.current++;
    setRun(null);
    if (!plan) return;
    methods.reset({
      athleteIds: onlyAthlete ? [onlyAthlete] : [],
      date: '',
      anchor: PLAN_ANCHOR.START,
      conflictMode: TRAINING_PLAN_CONFLICT_MODE.KEEP,
    });
    resetPreview();
  }, [plan, onlyAthlete, methods, resetPreview]);

  useEffect(
    () => () => {
      opening.current++;
    },
    [],
  );

  // A preview answers for the values it was asked with
  useEffect(() => {
    const subscription = methods.watch((_values, { type }) => {
      if (type === 'change') resetPreview();
    });
    return () => subscription.unsubscribe();
  }, [methods, resetPreview]);

  const previews = previewPlan.data;
  const selectedCount = methods.watch('athleteIds')?.length ?? 0;
  const tooMany = selectedCount > TRAINING_PLAN_APPLY_MAX_TARGETS;

  const follow = async (
    jobId: string,
    targets: PlanAthlete[],
    startedIn: number,
  ) => {
    const total = targets.length;
    const show = (done: number, notApplied: NotApplied[] | null = null) => {
      if (opening.current === startedIn) setRun({ total, done, notApplied });
    };
    show(0);

    const status = await followJob(jobId, ({ results, failures }) =>
      show(results.length + failures.length),
    );
    const isShown = opening.current === startedIn;
    if (!status) {
      toast.error(m.training_plans_apply_unknown());
      if (isShown) onClose();
      return;
    }
    const notApplied = notAppliedOf(targets, status);
    if (notApplied.length === 0) {
      toast.success(m.training_plans_applied_athletes({ count: total }));
      if (isShown) onClose();
    } else if (isShown) {
      show(total, notApplied);
    } else {
      toast.error(
        m.training_plans_not_applied_title({
          count: notApplied.length,
          total,
        }),
        {
          description: <NotAppliedList athletes={notApplied} />,
          // Long enough to read a few names
          duration: 12000,
        },
      );
    }
  };

  const onSubmit = methods.handleSubmit(async (values) => {
    if (!plan) return;
    const startedIn = opening.current;
    const request = {
      templateId: plan.trainingPlanTemplateId,
      body: toBody(values),
    };
    try {
      if (!previews) {
        await previewPlan.mutateAsync(request);
        return;
      }
      const response = await applyPlan.mutateAsync(request);
      if (response.status === 'queued') {
        const targets = athletes.filter(({ athleteId }) =>
          values.athleteIds.includes(athleteId),
        );
        // Not awaited: the job goes on if the dialog is closed
        void follow(response.jobId, targets, startedIn);
        return;
      }
      const sessions = response.results.reduce(
        (sum, result) => sum + result.sessions,
        0,
      );
      toast.success(m.training_plans_applied_success({ count: sessions }));
      onClose();
    } catch (error) {
      // A target the athlete has no threshold for: say which
      if (!toastMissingTargets(error)) toast.error(m.training_plans_failed());
    }
  });

  // Several calendars take the room of the form: "Back" returns to it
  const reviewing = canPick && !!previews;

  return (
    <Dialog open={plan !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {m.training_plans_apply_title({ name: plan?.name ?? '' })}
          </DialogTitle>
          <DialogDescription>
            {m.training_plans_weeks_count({ count: plan?.weeks ?? 0 })} ·{' '}
            {m.training_plans_sessions_count({ count: plan?.sessions ?? 0 })}
          </DialogDescription>
        </DialogHeader>
        {run ? (
          <ApplyPlanProgress {...run} onClose={onClose} />
        ) : athletes.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {m.training_plans_no_athlete()}
          </p>
        ) : (
          <FormProvider methods={methods} onSubmit={onSubmit}>
            <div className="space-y-4">
              {reviewing ? (
                <ApplyPlanPreviewList previews={previews} />
              ) : (
                <>
                  <RHFDatePicker
                    name="date"
                    label={m.training_plans_apply_date()}
                    required
                  />
                  <RHFSelect name="anchor" label={m.training_plans_anchor()}>
                    <SelectItem value={PLAN_ANCHOR.START}>
                      {m.training_plans_anchor_start()}
                    </SelectItem>
                    <SelectItem value={PLAN_ANCHOR.END}>
                      {m.training_plans_anchor_end()}
                    </SelectItem>
                  </RHFSelect>
                  <RHFSelect
                    name="conflictMode"
                    label={m.training_plans_conflicts()}
                  >
                    <SelectItem value={TRAINING_PLAN_CONFLICT_MODE.KEEP}>
                      {m.training_plans_conflicts_keep()}
                    </SelectItem>
                    <SelectItem value={TRAINING_PLAN_CONFLICT_MODE.REPLACE}>
                      {m.training_plans_conflicts_replace()}
                    </SelectItem>
                  </RHFSelect>
                  {canPick && (
                    <>
                      <Controller
                        name="athleteIds"
                        control={methods.control}
                        render={({ field }) => (
                          <AthletePicker
                            athletes={athletes}
                            selected={new Set(field.value)}
                            onChange={(selected) =>
                              field.onChange([...selected])
                            }
                          />
                        )}
                      />
                      {tooMany && (
                        <p role="alert" className="text-sm text-destructive">
                          {m.training_plans_athletes_max({
                            max: TRAINING_PLAN_APPLY_MAX_TARGETS,
                          })}
                        </p>
                      )}
                    </>
                  )}
                  {previews?.[0] && <ApplyPlanPreview preview={previews[0]} />}
                </>
              )}
              <div className="flex justify-end gap-2">
                {reviewing ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={resetPreview}
                    disabled={applyPlan.isPending}
                  >
                    {m.plan_for_athletes_back()}
                  </Button>
                ) : (
                  <Button type="button" variant="outline" onClick={onClose}>
                    {m.cancel()}
                  </Button>
                )}
                <Button
                  type="submit"
                  isLoading={previewPlan.isPending || applyPlan.isPending}
                  disabled={selectedCount === 0 || tooMany}
                >
                  {previews
                    ? m.training_plans_apply()
                    : m.training_plans_preview()}
                </Button>
              </div>
            </div>
          </FormProvider>
        )}
      </DialogContent>
    </Dialog>
  );
}
