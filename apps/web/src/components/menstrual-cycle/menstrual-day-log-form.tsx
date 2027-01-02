import {
  useDeleteMenstrualDayLogMutation,
  useSaveMenstrualDayLogMutation,
} from '@/api/menstrual-cycle';
import { Button } from '@/components/ui/button';
import { ChoiceChip } from '@/components/ui/choice-chip';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';

import {
  MENSTRUAL_FLOW,
  MENSTRUAL_SYMPTOM,
  MenstrualDayLogDto,
} from '@openathlete/shared';

import { FLOW_LABELS, SEVERITIES, SYMPTOM_LABELS } from './menstrual-labels';

const FLOWS = Object.values(MENSTRUAL_FLOW);
const SYMPTOMS = Object.values(MENSTRUAL_SYMPTOM);

/** Null is "not recorded", which differs from none and from absent */
type FormValues = {
  flow: MENSTRUAL_FLOW | null;
  symptoms: Record<MENSTRUAL_SYMPTOM, number | null>;
};

const toForm = (log: MenstrualDayLogDto | undefined): FormValues => ({
  flow: log?.flow ?? null,
  symptoms: Object.fromEntries(
    SYMPTOMS.map((symptom) => [
      symptom,
      log?.symptoms.find((noted) => noted.symptom === symptom)?.severity ??
        null,
    ]),
  ) as FormValues['symptoms'],
});

/** Bleeding and symptoms of one day. What is chosen can be taken back */
export function MenstrualDayLogForm({
  day,
  log,
  onSaved,
}: {
  day: string;
  log: MenstrualDayLogDto | undefined;
  onSaved: () => void;
}) {
  const save = useSaveMenstrualDayLogMutation();
  const remove = useDeleteMenstrualDayLogMutation();
  const {
    control,
    setValue,
    getValues,
    handleSubmit,
    formState: { isDirty },
  } = useForm<FormValues>({ defaultValues: toForm(log) });
  const { flow = null, symptoms } = useWatch({ control });

  const onSubmit = handleSubmit((values) => {
    // Always available: a period is saved as soon as it is tapped, and the
    // button then only closes the day
    if (!isDirty) return onSaved();
    const noted = SYMPTOMS.flatMap((symptom) => {
      const severity = values.symptoms[symptom];
      return severity === null ? [] : [{ symptom, severity }];
    });
    const options = {
      onSuccess: onSaved,
      onError: () => toast.error(m.menstrual_save_failed()),
    };
    if (values.flow !== null || noted.length > 0) {
      save.mutate({ date: day, flow: values.flow, symptoms: noted }, options);
    } else if (log) {
      // Everything taken back: a day without a note has no entry
      remove.mutate(log.menstrualDayLogId, options);
    } else {
      onSaved();
    }
  });

  return (
    <form className="space-y-6" onSubmit={onSubmit}>
      <section
        role="group"
        aria-labelledby="menstrual-flow"
        className="space-y-3"
      >
        <h3 id="menstrual-flow" className="text-sm font-medium">
          {m.menstrual_flow_title()}
        </h3>
        <div className="flex flex-wrap gap-2">
          {FLOWS.map((value) => (
            <ChoiceChip
              key={value}
              label={FLOW_LABELS[value]()}
              selected={flow === value}
              onToggle={() =>
                setValue('flow', flow === value ? null : value, {
                  shouldDirty: true,
                })
              }
            />
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div className="space-y-0.5">
          <h3 className="text-sm font-medium">
            {m.menstrual_symptoms_title()}
          </h3>
          <p className="text-sm text-muted-foreground">
            {m.menstrual_symptoms_hint()}
          </p>
        </div>
        <ul className="space-y-3">
          {SYMPTOMS.map((symptom) => {
            const severity = symptoms?.[symptom] ?? null;
            const labelId = `menstrual-symptom-${symptom}`;
            return (
              <li
                key={symptom}
                role="group"
                aria-labelledby={labelId}
                className="grid gap-1 sm:grid-cols-[minmax(0,1fr)_17rem] sm:items-center sm:gap-3"
              >
                <span id={labelId} className="min-w-0 text-sm wrap-break-word">
                  {SYMPTOM_LABELS[symptom]()}
                </span>
                <div className="grid grid-cols-4 overflow-hidden rounded-lg border">
                  {SEVERITIES.map(({ value, label }) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={severity === value}
                      onClick={() =>
                        setValue(
                          'symptoms',
                          {
                            ...getValues('symptoms'),
                            [symptom]: severity === value ? null : value,
                          },
                          { shouldDirty: true },
                        )
                      }
                      className={cn(
                        'min-h-11 border-l px-1 text-xs font-medium outline-none first:border-l-0 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset sm:min-h-9',
                        severity === value
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:bg-accent',
                      )}
                    >
                      {label()}
                    </button>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {/* The list is longer than the screen of a phone: saving stays at hand */}
      <div className="flex justify-end max-md:sticky max-md:-bottom-(--sheet-end) max-md:z-10 max-md:-mx-4 max-md:border-t max-md:bg-background max-md:px-4 max-md:pt-3 max-md:pb-[calc(0.75rem+var(--safe-bottom))]">
        <Button
          type="submit"
          className="max-md:h-12 max-md:w-full max-md:text-base"
          isLoading={save.isPending || remove.isPending}
        >
          {m.save()}
        </Button>
      </div>
    </form>
  );
}
