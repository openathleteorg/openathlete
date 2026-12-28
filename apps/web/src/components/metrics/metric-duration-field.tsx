import { m } from '@/paraglide/messages';
import { useState } from 'react';
import { useController } from 'react-hook-form';

import { METRIC_TYPE, metricValueLimits } from '@openathlete/shared';

import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { splitMetricHours } from './metric-stats';

interface Props {
  name: string;
  type: METRIC_TYPE;
  label: string;
  required?: boolean;
  describedBy?: string;
}

/** Both forms submit decimal hours. Keep the two inputs independent while typing. */
export function MetricDurationField({
  name,
  type,
  label,
  required,
  describedBy,
}: Props) {
  const { field, fieldState } = useController({ name });
  const [parts, setParts] = useState(() => {
    if (field.value == null || field.value === '')
      return { hours: '', minutes: '' };
    const { hours, minutes } = splitMetricHours(Number(field.value));
    return { hours: String(hours), minutes: String(minutes) };
  });
  const { max } = metricValueLimits(type);

  const change = (next: typeof parts) => {
    setParts(next);
    if (!next.hours && !next.minutes) {
      field.onChange('');
      return;
    }
    const hours = Number(next.hours);
    const minutes = Number(next.minutes);
    field.onChange(String(hours + minutes / 60));
  };

  return (
    <fieldset className="min-w-0 space-y-2" aria-describedby={describedBy}>
      <legend className="text-sm font-medium">
        {label} {required && '*'}
      </legend>
      <div className="grid grid-cols-2 gap-2">
        <Label className="min-w-0 flex-col items-start">
          {m.hours()}
          <Input
            ref={field.ref}
            type="number"
            inputMode="numeric"
            min={0}
            max={max}
            step={1}
            required={required && !parts.minutes}
            value={parts.hours}
            onChange={(e) => change({ ...parts, hours: e.target.value })}
            onBlur={field.onBlur}
            aria-invalid={fieldState.invalid}
          />
        </Label>
        <Label className="min-w-0 flex-col items-start">
          {m.minutes()}
          <Input
            type="number"
            inputMode="numeric"
            min={0}
            max={59}
            step={1}
            value={parts.minutes}
            onChange={(e) => change({ ...parts, minutes: e.target.value })}
            onBlur={field.onBlur}
            aria-invalid={fieldState.invalid}
          />
        </Label>
      </div>
      {fieldState.error && (
        <p role="alert" className="text-sm text-destructive">
          {m.metrics_value_positive()}
        </p>
      )}
    </fieldset>
  );
}
