import { m } from '@/paraglide/messages';
import { useId, useState } from 'react';
import { useController } from 'react-hook-form';

import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { paceToSpeed, speedToPace } from './metric-stats';

interface Props {
  name: string;
  label: string;
  required?: boolean;
  describedBy?: string;
}

/**
 * Typed as 3:59, held by the form as the speed it stands for (km/h or mph).
 * Text that is not a pace is held as NaN, which both forms refuse.
 */
export function MetricPaceField({ name, label, required, describedBy }: Props) {
  const { field, fieldState } = useController({ name });
  const id = useId();
  const [text, setText] = useState(() =>
    field.value == null || field.value === ''
      ? ''
      : speedToPace(Number(field.value)),
  );

  const change = (next: string) => {
    setText(next);
    // An empty optional field is skipped; a required one must not become 0
    field.onChange(
      !next.trim() && !required ? '' : String(paceToSpeed(next) ?? NaN),
    );
  };

  return (
    <div className="grid gap-3">
      <Label htmlFor={id}>
        {label} {required && '*'}
      </Label>
      <Input
        ref={field.ref}
        id={id}
        name={name}
        // Phones' number pads have no colon
        inputMode="text"
        autoComplete="off"
        placeholder="m:ss"
        required={required}
        value={text}
        onChange={(event) => change(event.target.value)}
        onBlur={field.onBlur}
        aria-describedby={describedBy}
        aria-invalid={fieldState.invalid}
      />
      {fieldState.error && (
        <p role="alert" className="text-sm text-destructive">
          {m.metrics_pace_invalid()}
        </p>
      )}
    </div>
  );
}
