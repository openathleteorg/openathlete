import { cn } from '@/utils/shadcn';
import type { ComponentProps } from 'react';

/** An on/off setting; label it with aria-labelledby or aria-label */
export function Switch({
  checked,
  onCheckedChange,
  className,
  ...props
}: Omit<ComponentProps<'button'>, 'onChange'> & {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={cn('w-switch', className)}
      onClick={() => onCheckedChange(!checked)}
      {...props}
    />
  );
}
