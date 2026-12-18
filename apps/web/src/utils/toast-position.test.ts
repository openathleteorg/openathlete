import { expect, it } from 'vitest';

import { toastPosition } from './toast-position';

it('centres toasts on the calendar pages only', () => {
  expect(toastPosition('/dashboard/calendar')).toBe('bottom-center');
  expect(toastPosition('/dashboard/calendar/12')).toBe('bottom-center');
  expect(toastPosition('/dashboard/statistics')).toBe('bottom-right');
  expect(toastPosition('/dashboard/calendars')).toBe('bottom-right');
});
