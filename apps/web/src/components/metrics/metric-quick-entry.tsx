import { AthleteMetric, useCreateMetricMutation } from '@/api/metric';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { hapticSelection } from '@/utils/haptics';
import { metricTypeLabelMap } from '@/utils/label-map/core/metric-type.label-map';
import { getMetricUnit, isPaceMetric } from '@/utils/metric-unit';
import { zodResolver } from '@hookform/resolvers/zod';
import { Minus, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import {
  METRIC_TYPE,
  createMetricBaseSchema,
  isMetricValueAllowed,
  metricFromDisplay,
  metricToDisplay,
} from '@openathlete/shared';

import { FormProvider, RHFDatePicker, RHFTextField } from '../hook-form';
import { MetricDurationField } from './metric-duration-field';
import { MetricPaceField } from './metric-pace-field';
import { formatMetricValue, hasOwnUnit, toMetricDay } from './metric-stats';
import { metricCategories, useMetricDateLabel } from './metric-utils';

/** Measured by hand: a watch fills the rest */
const MANUAL_METRICS = [
  METRIC_TYPE.WEIGHT,
  METRIC_TYPE.HR_REST,
  METRIC_TYPE.VMA,
  METRIC_TYPE.FTP_CYCLING,
];

/** What one tap on plus or minus changes, in the unit shown */
const STEPS: Partial<Record<METRIC_TYPE, number>> = {
  [METRIC_TYPE.WEIGHT]: 0.1,
  [METRIC_TYPE.HR_REST]: 1,
  [METRIC_TYPE.VMA]: 0.1,
  [METRIC_TYPE.FTP_CYCLING]: 1,
};

const quickEntrySchema = z.object({
  date: createMetricBaseSchema.shape.date,
  values: z
    .record(z.string(), z.string().optional())
    .superRefine((values, ctx) => {
      for (const [type, value] of Object.entries(values)) {
        if (!value?.trim()) continue;
        if (
          !isMetricValueAllowed(
            type as METRIC_TYPE,
            Number(value.replace(',', '.')),
          )
        )
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [type],
            message: m.metrics_value_positive(),
          });
      }
    }),
});
type QuickEntry = z.infer<typeof quickEntrySchema>;

interface P {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  latest: Record<string, AthleteMetric>;
  athleteId?: number;
}

export function MetricQuickEntry({ open, onOpenChange, latest, athleteId }: P) {
  const units = useUnits();
  const dateLabel = useMetricDateLabel();
  const [types, setTypes] = useState(MANUAL_METRICS);
  const createMetric = useCreateMetricMutation();
  const methods = useForm<QuickEntry>({
    resolver: zodResolver(quickEntrySchema),
    defaultValues: { date: new Date(), values: {} },
  });
  const { getValues, handleSubmit, reset, setValue } = methods;

  useEffect(() => {
    if (open) {
      reset({ date: new Date(), values: {} });
      setTypes(MANUAL_METRICS);
    }
  }, [open, reset]);

  const onSubmit = handleSubmit(async ({ date, values }) => {
    const entries = types.flatMap((type) => {
      const value = values[type]?.trim().replace(',', '.');
      return value
        ? [
            {
              type,
              value: metricFromDisplay(type, Number(value), units.unitSystem),
              date,
            },
          ]
        : [];
    });
    if (!entries.length) {
      toast.error(m.metrics_quick_nothing());
      return;
    }
    const results = await Promise.allSettled(
      entries.map((body) => createMetric.mutateAsync({ body, athleteId })),
    );
    if (results.some((result) => result.status === 'rejected')) {
      toast.error(m.metrics_save_failed());
      return;
    }
    toast.success(m.metrics_quick_saved({ count: entries.length }));
    onOpenChange(false);
  });

  /** Starts from the last value: a weight moves by a few hundred grams */
  const nudge = (type: METRIC_TYPE, direction: -1 | 1) => {
    const typed = Number(getValues(`values.${type}`)?.replace(',', '.'));
    const from =
      typed || metricToDisplay(type, latest[type].value, units.unitSystem);
    const step = STEPS[type] ?? 1;
    const next = Math.max(0, from + direction * step);
    const digits = step < 1 ? 1 : 0;
    const shown = next.toLocaleString(getLocale(), {
      useGrouping: false,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    hapticSelection();
    setValue(`values.${type}`, shown, {
      shouldDirty: true,
      shouldValidate: true,
    });
  };

  const lastValue = (type: METRIC_TYPE) => {
    const metric = latest[type];
    if (!metric) return m.metrics_no_value_yet();
    return m.metrics_quick_last_value({
      value: formatMetricValue(type, metric.value, units.unitSystem),
      date: dateLabel(toMetricDay(metric.date)),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{m.metrics_enter_values()}</DialogTitle>
          <DialogDescription>{m.metrics_quick_intro()}</DialogDescription>
        </DialogHeader>
        <FormProvider methods={methods} onSubmit={onSubmit}>
          <div className="flex flex-col gap-3">
            <RHFDatePicker
              name="date"
              label={m.date()}
              required
              max={new Date()}
            />
            {types.map((type) => (
              <div key={type} className="flex items-end gap-2">
                <div className="min-w-0 flex-1 space-y-1">
                  {hasOwnUnit(type) ? (
                    <MetricDurationField
                      name={`values.${type}`}
                      type={type}
                      label={metricTypeLabelMap[type]}
                      describedBy={`last-${type}`}
                    />
                  ) : isPaceMetric(type) ? (
                    <MetricPaceField
                      name={`values.${type}`}
                      label={`${metricTypeLabelMap[type]} (${getMetricUnit(type, units.unitSystem)})`}
                      describedBy={`last-${type}`}
                    />
                  ) : (
                    <RHFTextField
                      name={`values.${type}`}
                      label={`${metricTypeLabelMap[type]} (${getMetricUnit(type, units.unitSystem)})`}
                      inputMode="decimal"
                      aria-describedby={`last-${type}`}
                    />
                  )}
                  <span
                    id={`last-${type}`}
                    className="block text-xs text-muted-foreground"
                  >
                    {lastValue(type)}
                  </span>
                </div>
                {STEPS[type] !== undefined && latest[type] && (
                  <div className="mb-5 flex gap-1">
                    {([-1, 1] as const).map((direction) => (
                      <Button
                        key={direction}
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-(--control-h)"
                        aria-label={(direction < 0
                          ? m.metrics_quick_less
                          : m.metrics_quick_more)({
                          metric: metricTypeLabelMap[type],
                        })}
                        onClick={() => nudge(type, direction)}
                      >
                        {direction < 0 ? <Minus /> : <Plus />}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            <Select
              value=""
              onValueChange={(value) =>
                setTypes((current) => [...current, value as METRIC_TYPE])
              }
            >
              <SelectTrigger aria-label={m.metrics_quick_add_other()}>
                <SelectValue placeholder={m.metrics_quick_add_other()} />
              </SelectTrigger>
              <SelectContent>
                {metricCategories().map(({ key, label, types: inCategory }) => (
                  <div key={key}>
                    <div className="px-2 py-1.5 text-sm font-semibold text-muted-foreground">
                      {label}
                    </div>
                    {inCategory
                      .filter((type) => !types.includes(type))
                      .map((type) => (
                        <SelectItem key={type} value={type}>
                          {metricTypeLabelMap[type]}
                        </SelectItem>
                      ))}
                  </div>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="submit"
              className="w-full"
              isLoading={createMetric.isPending}
            >
              {m.save()}
            </Button>
          </div>
        </FormProvider>
      </DialogContent>
    </Dialog>
  );
}
