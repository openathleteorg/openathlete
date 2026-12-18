export type StatusTone = 'ok' | 'watch' | 'alert' | 'unknown';

/** Text and soft background of each tone, from the theme's status tokens */
export const statusToneClass: Record<StatusTone, string> = {
  ok: 'bg-status-ok-soft text-status-ok',
  watch: 'bg-status-watch-soft text-status-watch',
  alert: 'bg-status-alert-soft text-status-alert',
  unknown: 'bg-status-unknown-soft text-status-unknown',
};

/** Text colour only, for a figure in a table */
export const statusTextClass: Record<StatusTone, string> = {
  ok: 'text-status-ok',
  watch: 'text-status-watch',
  alert: 'text-status-alert',
  unknown: 'text-status-unknown',
};
