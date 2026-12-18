import { cn } from '@/utils/shadcn';
import { Slot } from '@radix-ui/react-slot';
import type { ComponentProps } from 'react';

export type WorldButtonVariant =
  | 'primary'
  | 'white'
  | 'secondary'
  | 'ghost'
  | 'danger'
  /** On the HUD: the panel colour, over the scenery */
  | 'panel';

/**
 * World's button. Mint is the one action that moves the rider forward, one
 * per screen; it lifts on hover and shows the logo's trail.
 */
export function WorldButton({
  variant = 'primary',
  size = 'md',
  icon = false,
  echo = false,
  asChild = false,
  className,
  type = 'button',
  ...props
}: ComponentProps<'button'> & {
  variant?: WorldButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  /** Square, for an icon alone: give it an aria-label */
  icon?: boolean;
  /** Keep the trail shown, for the screen's call to action */
  echo?: boolean;
  asChild?: boolean;
}) {
  const Component = asChild ? Slot : 'button';
  return (
    <Component
      className={cn('w-btn', className)}
      data-variant={variant === 'primary' ? undefined : variant}
      data-size={size === 'md' ? undefined : size}
      data-icon={icon || undefined}
      data-echo={echo || undefined}
      type={asChild ? undefined : type}
      {...props}
    />
  );
}
