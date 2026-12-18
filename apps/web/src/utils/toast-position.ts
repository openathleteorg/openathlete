import type { ToasterProps } from 'sonner';

// The calendar's week summary column (and its "…" menu) sits in the bottom
// right corner, where toasts stack by default: centre them on those pages.
export function toastPosition(pathname: string): ToasterProps['position'] {
  return /^\/dashboard\/calendar(\/|$)/.test(pathname)
    ? 'bottom-center'
    : 'bottom-right';
}
