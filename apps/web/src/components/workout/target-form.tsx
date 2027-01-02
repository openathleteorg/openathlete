import { useGetMyAthleteQuery } from '@/api/athlete';
import { useGetLatestMetricsQuery } from '@/api/metric/metric.hooks';
import { RHFNumberWithUnit } from '@/components/hook-form/rhf-number-with-unit';
import { RHFRpe } from '@/components/hook-form/rhf-rpe';
import {
  RHFVelocityPace,
  type VelocityUnit,
} from '@/components/hook-form/rhf-velocity-pace';
import { RHFZoneSelector } from '@/components/hook-form/rhf-zone-selector';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { metricTypeLabelMap } from '@/utils/label-map/core/metric-type.label-map';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useMemo, useState } from 'react';
import type { ControllerRenderProps } from 'react-hook-form';
import { FormProvider, useForm } from 'react-hook-form';
import { z } from 'zod';

import type { WorkoutStepTargetDto } from '@openathlete/shared';
import {
  SPORT_TYPE,
  WORKOUT_TARGET_TYPE,
  getCompatibleMetrics,
  getSportConfig,
  zoneReferenceSchema,
} from '@openathlete/shared';

import { useWorkoutAthleteId } from './workout-athlete-context';

/**
 * Default unit for the pace input, based on the sport's usual speed unit
 * (e.g. min/km for running, km/h for cycling)
 */
const getDefaultVelocityUnit = (sport?: SPORT_TYPE): VelocityUnit => {
  if (!sport) return 'km_per_h';
  switch (getSportConfig(sport)?.speedUnit) {
    case 'min/km':
    case 'min/mi':
      return 'min_per_km';
    case 'm/s':
      return 'm_per_s';
    default:
      return 'km_per_h';
  }
};

const TARGET_TYPES: { value: WORKOUT_TARGET_TYPE; getLabelFn: () => string }[] =
  [
    {
      value: WORKOUT_TARGET_TYPE.PACE,
      getLabelFn: () => m.target_form_type_pace(),
    },
    {
      value: WORKOUT_TARGET_TYPE.HEARTRATE,
      getLabelFn: () => m.target_form_type_heartrate(),
    },
    {
      value: WORKOUT_TARGET_TYPE.POWER,
      getLabelFn: () => m.target_form_type_power(),
    },
    {
      value: WORKOUT_TARGET_TYPE.CADENCE,
      getLabelFn: () => m.target_form_type_cadence(),
    },
    {
      value: WORKOUT_TARGET_TYPE.WEIGHT,
      getLabelFn: () => m.target_form_type_weight(),
    },
    {
      value: WORKOUT_TARGET_TYPE.ZONE,
      getLabelFn: () => m.target_form_type_zone(),
    },
    {
      value: WORKOUT_TARGET_TYPE.RPE,
      getLabelFn: () => m.target_form_type_rpe(),
    },
  ];

const targetFormSchema = z.object({
  targetType: z.nativeEnum(WORKOUT_TARGET_TYPE),
  targetMin: z.number().nullable().optional(),
  targetMax: z.number().nullable().optional(),
  targetValue: z.number().nullable().optional(),
  metricType: z.string().nullable().optional(),
  zoneReference: zoneReferenceSchema.nullable().optional(),
});

type TargetFormValues = z.infer<typeof targetFormSchema>;

/**
 * Adapter component for RPE field that converts between 0-1 (RHFRpe format) and 1-10 (workout format)
 */
function RpeFieldAdapter({
  field,
}: {
  field: ControllerRenderProps<TargetFormValues, 'targetValue'>;
}) {
  // RHFRpe stores 0-1, but workouts store 1-10
  // Create a temporary form context for RHFRpe with conversion
  const rpeValue = field.value ? field.value / 10 : undefined;
  const tempForm = useForm({
    defaultValues: { rpeValue },
  });

  // Sync field.value changes to temp form
  useEffect(() => {
    const newRpeValue = field.value ? field.value / 10 : undefined;
    tempForm.setValue('rpeValue', newRpeValue);
  }, [field.value, tempForm]);

  // Sync temp form changes back to main form
  useEffect(() => {
    const subscription = tempForm.watch((data) => {
      const newRpe = data.rpeValue;
      const workoutValue = newRpe !== undefined ? newRpe * 10 : undefined;
      if (field.value !== workoutValue) {
        field.onChange(workoutValue);
      }
    });
    return () => subscription.unsubscribe();
  }, [tempForm, field]);

  return (
    <FormProvider {...tempForm}>
      <RHFRpe name="rpeValue" label={m.target_form_single_value()} />
    </FormProvider>
  );
}

interface TargetFormProps {
  initialValues?: Partial<WorkoutStepTargetDto>;
  onSubmit: (values: TargetFormValues & { metricType?: string | null }) => void;
  onCancel?: () => void;
  submitLabel?: string;
  cancelLabel?: string;
  sport?: SPORT_TYPE;
}

/** Paces typed as such, stored as speeds: the faster one is the larger */
const isPaceRange = (values: TargetFormValues) =>
  values.targetType === WORKOUT_TARGET_TYPE.PACE && !values.metricType;

/**
 * Form for creating or editing a workout step target
 * Supports both range (min/max) and single value targets
 */
export function TargetForm({
  initialValues,
  onSubmit,
  onCancel,
  submitLabel = m.target_form_add(),
  cancelLabel = m.target_form_cancel(),
  sport,
}: TargetFormProps) {
  const units = useUnits();
  const { data: athlete } = useGetMyAthleteQuery();
  // Percentages read the session athlete's FTP or VMA, not the coach's
  const workoutAthleteId = useWorkoutAthleteId();
  const { data: latestMetrics = {} } = useGetLatestMetricsQuery(
    workoutAthleteId ?? athlete?.athleteId,
  );

  const [useRange, setUseRange] = useState(
    initialValues?.targetMin != null || initialValues?.targetMax != null,
  );

  // Check if initial values have metricType (meaning values are in 0-1 range)
  const initialMetricType = initialValues?.metricType || null;
  const hasInitialMetric = !!initialMetricType;

  // Convert initial values from percentage (0-1) to display format (0-100) if metricType exists
  const convertFromStoredPercentage = (
    value: number | null | undefined,
    metricType: string | null | undefined,
  ): number | null => {
    if (!value || !metricType) return value ?? null;
    // Value is stored as 0-1, convert to 0-100 for display
    return value * 100;
  };

  // Convert display format (0-100) to stored format (0-1) if metricType exists
  const convertToStoredPercentage = (
    value: number | null | undefined,
    metricType: string | null | undefined,
  ): number | null => {
    if (!value || !metricType) return value ?? null;
    // Convert 0-100 to 0-1 range for storage
    return value / 100;
  };

  const isInitialWeight =
    initialValues?.targetType === WORKOUT_TARGET_TYPE.WEIGHT;
  // Pounds to a decimal; kilograms as stored
  const toDisplayWeight = (value: number | null | undefined): number | null =>
    value === null || value === undefined
      ? null
      : units.weightFactor === 1
        ? value
        : Number((value * units.weightFactor).toFixed(1));

  const form = useForm<TargetFormValues>({
    resolver: zodResolver(
      targetFormSchema.superRefine((values, ctx) => {
        if (!useRange || values.targetType === WORKOUT_TARGET_TYPE.ZONE) return;
        if (values.targetType === WORKOUT_TARGET_TYPE.RPE) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['targetMax'],
            message: m.target_form_rpe_range_not_supported(),
          });
        } else if (
          values.targetMin == null ||
          values.targetMax == null ||
          values.targetMin === values.targetMax ||
          // 4:30 to 5:00 per km is how a pace range reads, fastest first:
          // saved the right way round rather than refused
          (values.targetMin > values.targetMax && !isPaceRange(values))
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [values.targetMin == null ? 'targetMin' : 'targetMax'],
            message: m.target_form_range_invalid(),
          });
        }
      }),
    ),
    defaultValues: {
      targetType: initialValues?.targetType || WORKOUT_TARGET_TYPE.HEARTRATE,
      targetMin: hasInitialMetric
        ? convertFromStoredPercentage(
            initialValues?.targetMin,
            initialMetricType,
          )
        : isInitialWeight
          ? toDisplayWeight(initialValues?.targetMin)
          : (initialValues?.targetMin ?? null),
      targetMax: hasInitialMetric
        ? convertFromStoredPercentage(
            initialValues?.targetMax,
            initialMetricType,
          )
        : isInitialWeight
          ? toDisplayWeight(initialValues?.targetMax)
          : (initialValues?.targetMax ?? null),
      targetValue: hasInitialMetric
        ? convertFromStoredPercentage(
            initialValues?.targetValue,
            initialMetricType,
          )
        : isInitialWeight
          ? toDisplayWeight(initialValues?.targetValue)
          : (initialValues?.targetValue ?? null),
      metricType: initialMetricType,
      zoneReference: initialValues?.zoneReference ?? null,
    },
  });

  const selectedTargetType = form.watch('targetType');
  const selectedMetricType = form.watch('metricType');

  // Get compatible metrics for the selected target type
  const compatibleMetrics = useMemo(() => {
    return getCompatibleMetrics(selectedTargetType);
  }, [selectedTargetType]);

  // Filter to only show metrics that the athlete has
  const availableMetrics = useMemo(() => {
    return compatibleMetrics.filter(
      (metricType) => latestMetrics[metricType]?.value,
    );
  }, [compatibleMetrics, latestMetrics]);

  // For ZONE type, use targetValue (not range)
  const isZoneType = selectedTargetType === 'ZONE';
  const showRange = useRange && !isZoneType;
  const hasMetric = !!selectedMetricType;
  const defaultVelocityUnit = getDefaultVelocityUnit(sport);

  const handleSubmit = (values: TargetFormValues) => {
    // Convert values from display format (0-100) to stored format (0-1) if metricType is set
    let finalMin = values.targetMin;
    let finalMax = values.targetMax;
    let finalValue = values.targetValue;

    if (values.metricType) {
      finalMin = convertToStoredPercentage(values.targetMin, values.metricType);
      finalMax = convertToStoredPercentage(values.targetMax, values.metricType);
      finalValue = convertToStoredPercentage(
        values.targetValue,
        values.metricType,
      );
    } else if (values.targetType === WORKOUT_TARGET_TYPE.WEIGHT) {
      // A load shown unchanged saves as stored: 60 kg is 132.3 lb, which
      // would come back as 60.01 kg
      const fromDisplayWeight = (
        shown: number | null | undefined,
        original: number | null | undefined,
      ) => {
        if (shown === null || shown === undefined) return null;
        if (
          isInitialWeight &&
          original !== null &&
          original !== undefined &&
          shown === toDisplayWeight(original)
        ) {
          return original;
        }
        return shown / units.weightFactor;
      };
      finalMin = fromDisplayWeight(values.targetMin, initialValues?.targetMin);
      finalMax = fromDisplayWeight(values.targetMax, initialValues?.targetMax);
      finalValue = fromDisplayWeight(
        values.targetValue,
        initialValues?.targetValue,
      );
    }

    if (
      isPaceRange(values) &&
      finalMin != null &&
      finalMax != null &&
      finalMin > finalMax
    )
      [finalMin, finalMax] = [finalMax, finalMin];

    // Clear unused fields based on range toggle and type
    const cleanedValues = {
      ...values,
      targetMin: showRange ? finalMin : null,
      targetMax: showRange ? finalMax : null,
      targetValue: !showRange || isZoneType ? finalValue : null,
      metricType: values.metricType || null,
      zoneReference: isZoneType ? (values.zoneReference ?? null) : null,
    };
    onSubmit(cleanedValues);
  };

  return (
    <Form {...form}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          form.handleSubmit(handleSubmit)(e);
        }}
        className="space-y-3 md:space-y-4"
      >
        {/* Target Type */}
        <FormField
          control={form.control}
          name="targetType"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{m.target_form_type()}</FormLabel>
              <Select onValueChange={field.onChange} defaultValue={field.value}>
                <FormControl>
                  <SelectTrigger>
                    <SelectValue
                      placeholder={m.target_form_type_placeholder()}
                    />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {TARGET_TYPES.map((type) => (
                    <SelectItem key={type.value} value={type.value}>
                      {type.getLabelFn()}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormDescription>
                {m.target_form_type_description()}
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        {/* Metric Type Selector - only for compatible target types */}
        {availableMetrics.length > 0 && (
          <FormField
            control={form.control}
            name="metricType"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{m.target_form_metric_type()}</FormLabel>
                <Select
                  onValueChange={(value) => {
                    field.onChange(value === 'none' ? null : value);
                  }}
                  value={field.value || 'none'}
                >
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue
                        placeholder={m.target_form_metric_type_placeholder()}
                      />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="none">
                      {m.target_form_metric_type_none()}
                    </SelectItem>
                    {availableMetrics.map((metricType) => (
                      <SelectItem key={metricType} value={metricType}>
                        {metricTypeLabelMap[metricType]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormDescription>
                  {m.target_form_metric_type_description()}
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        )}

        {/* Range Toggle - hidden for ZONE */}
        {!isZoneType && (
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id="useRange"
              checked={useRange}
              onChange={(e) => setUseRange(e.target.checked)}
              className="h-4 w-4 rounded border-gray-300"
            />
            <label htmlFor="useRange" className="text-sm font-medium">
              {m.target_form_use_range()}
            </label>
          </div>
        )}

        {/* Value Inputs */}
        {isZoneType ? (
          <RHFZoneSelector
            name="targetValue"
            referenceName="zoneReference"
            label={m.target_form_single_value()}
            sport={sport}
          />
        ) : selectedTargetType === 'PACE' ? (
          showRange ? (
            <div className="grid grid-cols-1 gap-4">
              {hasMetric ? (
                <RHFNumberWithUnit
                  name="targetMin"
                  label={m.target_form_min_value()}
                  unit={hasMetric ? '%' : m.bpm()}
                  min={0}
                />
              ) : (
                <RHFVelocityPace
                  name="targetMin"
                  label={m.target_form_min_value()}
                  defaultUnit={defaultVelocityUnit}
                />
              )}
              {hasMetric ? (
                <RHFNumberWithUnit
                  name="targetMax"
                  label={m.target_form_max_value()}
                  unit={hasMetric ? '%' : m.bpm()}
                  min={0}
                />
              ) : (
                <RHFVelocityPace
                  name="targetMax"
                  label={m.target_form_max_value()}
                  defaultUnit={defaultVelocityUnit}
                />
              )}
            </div>
          ) : hasMetric ? (
            <RHFNumberWithUnit
              name="targetValue"
              label={m.target_form_single_value()}
              unit={hasMetric ? '%' : m.bpm()}
              min={0}
            />
          ) : (
            <RHFVelocityPace
              name="targetValue"
              label={m.target_form_single_value()}
              defaultUnit={defaultVelocityUnit}
            />
          )
        ) : selectedTargetType === 'HEARTRATE' ? (
          showRange ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <RHFNumberWithUnit
                name="targetMin"
                label={m.target_form_min_value()}
                unit={hasMetric ? '%' : m.bpm()}
                min={0}
              />
              <RHFNumberWithUnit
                name="targetMax"
                label={m.target_form_max_value()}
                unit={hasMetric ? '%' : m.bpm()}
                min={0}
              />
            </div>
          ) : (
            <RHFNumberWithUnit
              name="targetValue"
              label={m.target_form_single_value()}
              unit={hasMetric ? '%' : m.bpm()}
              min={0}
            />
          )
        ) : selectedTargetType === 'POWER' ? (
          showRange ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <RHFNumberWithUnit
                name="targetMin"
                label={m.target_form_min_value()}
                unit={hasMetric ? '%' : m.watts()}
                min={0}
              />
              <RHFNumberWithUnit
                name="targetMax"
                label={m.target_form_max_value()}
                unit={hasMetric ? '%' : m.watts()}
                min={0}
              />
            </div>
          ) : (
            <RHFNumberWithUnit
              name="targetValue"
              label={m.target_form_single_value()}
              unit={hasMetric ? '%' : m.watts()}
              min={0}
            />
          )
        ) : selectedTargetType === 'CADENCE' ? (
          showRange ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <RHFNumberWithUnit
                name="targetMin"
                label={m.target_form_min_value()}
                unit={m.rpm()}
                min={0}
              />
              <RHFNumberWithUnit
                name="targetMax"
                label={m.target_form_max_value()}
                unit={m.rpm()}
                min={0}
              />
            </div>
          ) : (
            <RHFNumberWithUnit
              name="targetValue"
              label={m.target_form_single_value()}
              unit={m.rpm()}
              min={0}
            />
          )
        ) : selectedTargetType === 'WEIGHT' ? (
          showRange ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <RHFNumberWithUnit
                name="targetMin"
                label={m.target_form_min_value()}
                unit={units.weightLabel}
                min={0}
              />
              <RHFNumberWithUnit
                name="targetMax"
                label={m.target_form_max_value()}
                unit={units.weightLabel}
                min={0}
              />
            </div>
          ) : (
            <RHFNumberWithUnit
              name="targetValue"
              label={m.target_form_single_value()}
              unit={units.weightLabel}
              min={0}
            />
          )
        ) : selectedTargetType === 'RPE' ? (
          showRange ? (
            <div className="text-sm text-muted-foreground">
              {m.target_form_rpe_range_not_supported()}
            </div>
          ) : (
            <FormField
              control={form.control}
              name="targetValue"
              render={({ field }) => <RpeFieldAdapter field={field} />}
            />
          )
        ) : null}

        {showRange &&
          selectedTargetType !== WORKOUT_TARGET_TYPE.RPE &&
          (form.formState.errors.targetMin ||
            form.formState.errors.targetMax) && (
            <p role="alert" className="text-sm text-destructive">
              {form.formState.errors.targetMin?.message ??
                form.formState.errors.targetMax?.message}
            </p>
          )}

        <div className="flex flex-col-reverse md:flex-row justify-end gap-2">
          {onCancel && (
            <Button type="button" variant="outline" onClick={onCancel}>
              {cancelLabel}
            </Button>
          )}
          <Button type="submit">{submitLabel}</Button>
        </div>
      </form>
    </Form>
  );
}
