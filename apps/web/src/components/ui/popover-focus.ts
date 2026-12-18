import type * as PopoverPrimitive from '@radix-ui/react-popover';
import type * as React from 'react';

type FocusOutsideEvent = Parameters<
  NonNullable<
    React.ComponentProps<typeof PopoverPrimitive.Content>['onFocusOutside']
  >
>[0];

// Safari doesn't focus a tapped button, so in a dialog the dialog's focus
// trap moves focus back onto the dialog itself as the popover opens, which
// closed it at once on iPhone. Focus landing on a field still closes it.
export function keepOpenWhenFocusReturnsToDialog(event: FocusOutsideEvent) {
  if ((event.target as Element | null)?.matches?.('[role=dialog]')) {
    event.preventDefault();
  }
}
