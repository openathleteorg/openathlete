import { useCreateCycleMutation, useUpdateCycleMutation } from '@/api/cycle';
import { useGetMeQuery } from '@/api/user';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import { zodResolver } from '@hookform/resolvers/zod';
import { usePostHog } from 'posthog-js/react';
import { useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import { CYCLE_KIND, Cycle, SPORT_TYPE } from '@openathlete/shared';

import {
  CYCLE_COLORS,
  DEFAULT_CYCLE_COLOR,
} from '../calendar/constants/cycle-colors';
import { useCalendarContext } from '../calendar/hooks/use-calendar-context';
import {
  cycleKindIcon,
  cycleKindLabel,
  isUnavailableKind,
} from '../calendar/utils/cycle-kind';
import {
  endOfLocalDateInput,
  startOfLocalDateInput,
} from '../calendar/utils/local-date';
import {
  FormProvider,
  RHFDatePicker,
  RHFMultiSportSelector,
  RHFTextField,
} from '../hook-form';
import { RHFTextarea } from '../hook-form/rhf-textarea';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../ui/dialog';
import { Label } from '../ui/label';

// Form schema with string dates for date inputs
const cycleFormSchema = z
  .object({
    name: z.string().min(1),
    description: z.string().optional(),
    startDate: z.string(),
    endDate: z.string(),
    color: z.string().optional(),
    kind: z.nativeEnum(CYCLE_KIND),
    /** Some sports stay possible: `allowedSports` says which */
    someSports: z.boolean(),
    allowedSports: z.array(z.nativeEnum(SPORT_TYPE)),
  })
  .refine(
    ({ kind, someSports, allowedSports }) =>
      !isUnavailableKind(kind) || !someSports || allowedSports.length > 0,
    () => ({
      path: ['allowedSports'],
      message: m.cycle_only_sports_required(),
    }),
  );

type CycleFormValues = z.infer<typeof cycleFormSchema>;

type P =
  | {
      open: boolean;
      onClose: () => void;
      startDate?: Date;
      endDate?: Date;
      /** A new cycle was saved: the calendar reviews the sessions it covers */
      onCreated?: (cycle: Cycle) => void;
    }
  | {
      open: boolean;
      onClose: () => void;
      cycle?: Cycle;
    };

export function CreateCycleDialog({ open, onClose, ...rest }: P) {
  const { athleteId } = useCalendarContext();
  const posthog = usePostHog();
  const { data: me } = useGetMeQuery();
  const edit = 'cycle' in rest;
  const create = 'startDate' in rest && 'endDate' in rest;

  const initialStartDate = useMemo(() => {
    if (create && rest.startDate) {
      const d = new Date(rest.startDate);
      d.setHours(0, 0, 0, 0);
      return d;
    } else if (edit && rest.cycle) {
      return new Date(rest.cycle.startDate);
    }
    return new Date();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rest]);

  const initialEndDate = useMemo(() => {
    if (create && rest.endDate) {
      const d = new Date(rest.endDate);
      d.setHours(23, 59, 59, 999);
      return d;
    } else if (edit && rest.cycle) {
      return new Date(rest.cycle.endDate);
    }
    return new Date();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rest]);

  // Convert Date to string format for date inputs (YYYY-MM-DD)
  const formatDateForInput = (date: Date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const createCycleMutation = useCreateCycleMutation({
    onSuccess: (cycle) => {
      posthog?.capture('cycle_created', { kind: cycle.kind });
      onClose();
      if (create) rest.onCreated?.(cycle);
      toast.success(m.cycle_created_successfully());
    },
    onError: () => {
      toast.error(m.failed_to_create_cycle());
    },
  });

  const updateCycleMutation = useUpdateCycleMutation({
    onSuccess: () => {
      posthog?.capture('cycle_updated');
      onClose();
      toast.success(m.cycle_updated_successfully());
    },
    onError: () => {
      toast.error(m.failed_to_update_cycle());
    },
  });

  const methods = useForm<CycleFormValues>({
    resolver: zodResolver(cycleFormSchema, undefined),
    defaultValues:
      edit && rest.cycle
        ? {
            name: rest.cycle.name,
            description: rest.cycle.description || '',
            startDate: formatDateForInput(initialStartDate),
            endDate: formatDateForInput(initialEndDate),
            color: rest.cycle.color || '#3b82f6',
            kind: rest.cycle.kind as CYCLE_KIND,
            someSports: !!rest.cycle.allowedSports?.length,
            allowedSports: (rest.cycle.allowedSports ?? []) as SPORT_TYPE[],
          }
        : {
            name: '',
            description: '',
            startDate: formatDateForInput(initialStartDate),
            endDate: formatDateForInput(initialEndDate),
            color: DEFAULT_CYCLE_COLOR,
            kind: CYCLE_KIND.TRAINING,
            someSports: false,
            allowedSports: [],
          },
  });

  const { handleSubmit, watch } = methods;

  const onSubmit = handleSubmit(async (data) => {
    // Convert string dates back to Date objects for submission
    const submitData = {
      name: data.name,
      description: data.description || '',
      startDate: startOfLocalDateInput(data.startDate),
      endDate: endOfLocalDateInput(data.endDate),
      color: data.color,
      kind: data.kind,
      allowedSports:
        isUnavailableKind(data.kind) && data.someSports
          ? data.allowedSports
          : [],
    };

    if (create) {
      createCycleMutation.mutate({ ...submitData, athleteId });
    }
    if (edit && rest.cycle) {
      updateCycleMutation.mutate({
        cycleId: rest.cycle.cycleId,
        body: submitData,
      });
    }
  });

  const colorValue = watch('color');
  const kind = watch('kind');
  const unavailable = isUnavailableKind(kind);
  const someSports = watch('someSports');

  // Choosing a kind names the cycle after it, unless the name was typed
  const chooseKind = (next: CYCLE_KIND) => {
    const name = methods.getValues('name');
    const named = Object.values(cycleKindLabel).some(
      (label) => label() === name,
    );
    methods.setValue('kind', next);
    if (!name || named) {
      methods.setValue(
        'name',
        next === CYCLE_KIND.TRAINING ? '' : cycleKindLabel[next](),
      );
    }
  };

  if ((create && (!rest.startDate || !rest.endDate)) || (edit && !rest.cycle)) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{edit ? m.edit_cycle() : m.create_cycle()}</DialogTitle>
        </DialogHeader>
        <FormProvider
          methods={methods}
          onSubmit={onSubmit}
          className="flex flex-col gap-4 pt-3"
        >
          <div className="flex flex-col gap-2">
            <Label id="cycle-kind-label">{m.cycle_kind()}</Label>
            <div
              role="radiogroup"
              aria-labelledby="cycle-kind-label"
              className="flex flex-wrap gap-2"
            >
              {Object.values(CYCLE_KIND).map((value) => {
                const Icon = cycleKindIcon[value];
                const checked = kind === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    onClick={() => chooseKind(value)}
                    className={cn(
                      'flex min-h-10 items-center gap-2 rounded-md border px-3 text-sm transition-colors',
                      checked
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'hover:bg-muted',
                    )}
                  >
                    <Icon className="size-4" />
                    {cycleKindLabel[value]()}
                  </button>
                );
              })}
            </div>
            {unavailable && (
              <p className="text-xs text-muted-foreground">
                {someSports
                  ? m.cycle_only_sports_help()
                  : m.cycle_kind_unavailable_help()}
              </p>
            )}
          </div>

          {unavailable && (
            <div className="flex flex-col gap-2" data-period-sports>
              <Label id="cycle-sports-label">{m.cycle_possible_label()}</Label>
              <div
                role="radiogroup"
                aria-labelledby="cycle-sports-label"
                className="flex flex-wrap gap-2"
              >
                {[false, true].map((value) => (
                  <button
                    key={String(value)}
                    type="button"
                    role="radio"
                    aria-checked={someSports === value}
                    onClick={() => methods.setValue('someSports', value)}
                    className={cn(
                      'min-h-10 rounded-md border px-3 text-sm transition-colors',
                      someSports === value
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'hover:bg-muted',
                    )}
                  >
                    {value ? m.cycle_only_sports() : m.cycle_no_training()}
                  </button>
                ))}
              </div>
              {someSports && (
                <RHFMultiSportSelector
                  name="allowedSports"
                  aria-label={m.cycle_only_sports()}
                  selectAll={false}
                  icons
                  // A coach's own sports say nothing of their athlete's
                  first={
                    me?.athlete?.athleteId === athleteId || !athleteId
                      ? (me?.practicedSports as SPORT_TYPE[] | undefined)
                      : undefined
                  }
                />
              )}
            </div>
          )}

          <RHFTextField
            name="name"
            type="text"
            placeholder={m.cycle_name_placeholder()}
            label={m.cycle_name()}
            required
          />

          <RHFTextarea
            name="description"
            placeholder={m.cycle_description_placeholder()}
            label={m.description()}
            className="min-h-[80px]"
          />

          <div className="grid grid-cols-2 gap-4">
            <RHFDatePicker
              name="startDate"
              label={m.start_date()}
              required
              max={
                watch('endDate')
                  ? startOfLocalDateInput(watch('endDate'))
                  : undefined
              }
            />
            <RHFDatePicker
              name="endDate"
              label={m.end_date()}
              required
              min={
                watch('startDate')
                  ? startOfLocalDateInput(watch('startDate'))
                  : undefined
              }
            />
          </div>

          {/* Periods without training share one hatched grey look */}
          <div className={cn('flex flex-col gap-2', unavailable && 'hidden')}>
            <Label htmlFor="color">{m.color()}</Label>
            <div className="grid grid-cols-10 gap-2">
              {CYCLE_COLORS.map((color) => (
                <button
                  key={color.value}
                  type="button"
                  onClick={() => methods.setValue('color', color.value)}
                  className={cn(
                    'h-10 rounded-md border-2 transition-all hover:scale-105',
                    colorValue === color.value
                      ? 'border-gray-900 ring-gray-900 border-3'
                      : 'border-gray-200',
                  )}
                  style={{ backgroundColor: color.value }}
                  title={color.name}
                />
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={
                createCycleMutation.isPending || updateCycleMutation.isPending
              }
            >
              {m.cancel()}
            </Button>
            <Button
              type="submit"
              isLoading={
                createCycleMutation.isPending || updateCycleMutation.isPending
              }
            >
              {edit ? m.save() : m.create()}
            </Button>
          </div>
        </FormProvider>
      </DialogContent>
    </Dialog>
  );
}
