import { cn } from '@/utils/shadcn';

import { useRadioKeys } from './radio-keys';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

/** One choice among a few, all visible: a radio group */
export function Segmented<T extends string>({
  value,
  options,
  onValueChange,
  className,
  ...aria
}: {
  value: T;
  options: SegmentedOption<T>[];
  onValueChange: (value: T) => void;
  className?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
}) {
  const { onKeyDown, item } = useRadioKeys(
    options.map((option) => option.value),
    value,
    onValueChange,
  );
  return (
    <div
      role="radiogroup"
      className={cn('w-seg', className)}
      onKeyDown={onKeyDown}
      {...aria}
    >
      {options.map((option, index) => (
        <button
          key={option.value}
          type="button"
          {...item(index)}
          onClick={() => onValueChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
