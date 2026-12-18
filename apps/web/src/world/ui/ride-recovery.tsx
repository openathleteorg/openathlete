import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import * as Dialog from '@radix-ui/react-dialog';
import { useState } from 'react';

import type { IslandRoute } from '../island/routes';
import type { RideBackup } from '../record/ride-backup';
import { formatClock, formatKm } from './format';
import { IconTile, WorldButton } from './kit';
import { BikeIcon } from './kit/icons';
import { routeName } from './route-name';

/** "2 h ago", in the rider's language */
function since(ms: number) {
  const format = new Intl.RelativeTimeFormat(getLocale(), { numeric: 'auto' });
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return format.format(-Math.max(1, minutes), 'minute');
  const hours = Math.round(minutes / 60);
  if (hours < 48) return format.format(-hours, 'hour');
  return format.format(-Math.round(hours / 24), 'day');
}

/**
 * A ride World lost (the tab crashed, the phone killed the app, the battery
 * went), offered back when World opens: ridden on from where it stopped,
 * saved as it is, or let go.
 */
export function RideRecovery({
  backup,
  route,
  container,
  onResume,
  onSave,
  onDiscard,
}: {
  backup: RideBackup;
  /** Its route, if the island still has it: else it can only be saved */
  route: IslandRoute | null;
  container: HTMLElement | null;
  onResume: () => void;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const seconds = backup.recorder.samples.length;
  const canResume = !backup.ended && route !== null;
  return (
    <Dialog.Root open>
      <Dialog.Portal container={container}>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgb(5_12_52/0.6)]" />
        <Dialog.Content
          onEscapeKeyDown={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => event.preventDefault()}
          className="w-sheet-in fixed inset-x-0 bottom-0 z-50 mx-auto grid w-full max-w-[460px] gap-4 rounded-t-[24px] bg-[var(--w-ink)] px-5 pt-6 pb-[calc(var(--safe-bottom)+20px)] text-[var(--w-text)] outline-none md:top-1/2 md:bottom-auto md:-translate-y-1/2 md:rounded-[24px] md:pb-5"
        >
          <div className="flex items-center gap-3">
            <IconTile color="var(--w-mint)" className="size-12 flex-none">
              <BikeIcon />
            </IconTile>
            <div className="min-w-0">
              <Dialog.Title className="w-display text-xl font-bold">
                {backup.ended
                  ? m.world_recovery_unsaved_title()
                  : m.world_recovery_title()}
              </Dialog.Title>
              <Dialog.Description className="text-[13px] text-[var(--w-mute)]">
                {[
                  route ? routeName(route) : null,
                  since(Date.now() - backup.savedAt),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Dialog.Description>
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-2">
            {[
              [m.world_recovery_time(), formatClock(seconds)],
              [
                m.world_recovery_distance(),
                `${formatKm(backup.ride.distanceM)} km`,
              ],
            ].map(([label, value]) => (
              <div
                key={label}
                className="rounded-[16px] bg-[rgb(238_242_255/0.05)] px-3 py-2.5"
              >
                <dt className="text-[11px] font-semibold tracking-[0.08em] text-[var(--w-mute)] uppercase">
                  {label}
                </dt>
                <dd className="w-display text-2xl tabular-nums font-bold">
                  {value}
                </dd>
              </div>
            ))}
          </dl>

          <p className="text-sm text-[var(--w-text-soft)]">
            {canResume ? m.world_recovery_body() : m.world_recovery_body_save()}
          </p>

          {confirmDiscard ? (
            <div className="grid gap-2" role="alert">
              <p className="text-sm font-semibold text-[var(--w-rose)]">
                {m.world_summary_discard_confirm()}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <WorldButton
                  variant="secondary"
                  onClick={() => setConfirmDiscard(false)}
                >
                  {m.world_recovery_keep()}
                </WorldButton>
                <WorldButton variant="danger" onClick={onDiscard}>
                  {m.world_summary_discard()}
                </WorldButton>
              </div>
            </div>
          ) : (
            <div className="grid gap-2">
              {canResume && (
                <WorldButton size="lg" onClick={onResume}>
                  {m.world_recovery_resume()}
                </WorldButton>
              )}
              <WorldButton
                size={canResume ? 'md' : 'lg'}
                variant={canResume ? 'secondary' : 'primary'}
                onClick={onSave}
              >
                {m.world_recovery_save()}
              </WorldButton>
              <WorldButton
                variant="ghost"
                size="sm"
                onClick={() => setConfirmDiscard(true)}
              >
                {m.world_summary_discard()}
              </WorldButton>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
