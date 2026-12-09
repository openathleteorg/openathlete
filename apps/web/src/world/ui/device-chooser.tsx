import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import { BleClient } from '@capacitor-community/bluetooth-le';
import * as Dialog from '@radix-ui/react-dialog';
import { type ReactNode, useEffect, useState } from 'react';

import type { ChooserState, FoundDevice } from '../devices/chooser';
import type { SensorRole } from '../devices/transport';
import { deviceChooser, useDeviceChooser } from '../hub';
import { IconTile, WorldButton } from './kit';
import {
  AlertIcon,
  BikeIcon,
  BoltIcon,
  CloseIcon,
  CrankIcon,
  HeartIcon,
} from './kit/icons';
import { ROLE_LABELS } from './role-labels';

const ROLE_LOOK: Record<SensorRole, { icon: ReactNode; color: string }> = {
  trainer: { icon: <BikeIcon />, color: 'var(--w-mint)' },
  power: { icon: <BoltIcon />, color: 'var(--w-mango)' },
  cadence: { icon: <CrankIcon />, color: 'var(--w-sun)' },
  heartRate: { icon: <HeartIcon />, color: 'var(--w-rose)' },
};

const HEADINGS: Record<SensorRole, () => string> = {
  trainer: m.world_chooser_trainer,
  power: m.world_chooser_power,
  cadence: m.world_chooser_cadence,
  heartRate: m.world_chooser_heart_rate,
};

/** After this long with nothing found, the usual reasons, ms */
const HELP_AFTER_MS = 9000;

/** Four bars, from about -95 dBm (far, behind a wall) to -55 (next to it) */
function SignalBars({ rssi }: { rssi: number | null }) {
  const bars =
    rssi === null ? 0 : Math.max(1, Math.min(4, Math.round((rssi + 100) / 11)));
  return (
    <span
      className="flex h-[14px] items-end gap-[2px]"
      role="img"
      aria-label={m.world_chooser_signal({ bars })}
    >
      {[1, 2, 3, 4].map((bar) => (
        <span
          key={bar}
          className={cn(
            'w-[3px] rounded-[1px]',
            bar <= bars ? 'bg-[var(--w-mint)]' : 'bg-[rgb(238_242_255/0.18)]',
          )}
          style={{ height: `${bar * 25}%` }}
        />
      ))}
    </span>
  );
}

function DeviceRow({
  device,
  role,
  state,
}: {
  device: FoundDevice;
  role: SensorRole;
  state: ChooserState;
}) {
  // What the device is, or the role asked for when it says nothing
  const kind = device.kinds.includes(role) ? role : (device.kinds[0] ?? role);
  const look = ROLE_LOOK[kind];
  const picked = state.picked === device.id;
  const busy = state.phase === 'connecting';
  return (
    <li className="w-slide-in">
      <button
        type="button"
        disabled={busy}
        onClick={() => deviceChooser.pick(device.id)}
        className={cn(
          'flex w-full items-center gap-3 rounded-[16px] border border-[var(--w-line)] bg-[rgb(238_242_255/0.04)] px-3 py-2.5 text-left transition-[background,transform,opacity] active:scale-[0.98]',
          'hover:bg-[rgb(238_242_255/0.08)] focus-visible:outline-2 focus-visible:outline-[var(--w-sky)]',
          picked && 'border-[var(--w-mint)] bg-[rgb(76_255_169/0.08)]',
          busy && !picked && 'opacity-40',
        )}
      >
        <IconTile
          color={look.color}
          className={cn('size-10 flex-none', picked && 'w-breathe')}
        >
          {look.icon}
        </IconTile>
        <span className="min-w-0 flex-1">
          <span className="w-display block truncate text-[15px] font-semibold">
            {device.name || m.world_chooser_unnamed()}
          </span>
          <span className="block truncate text-[12px] text-[var(--w-mute)]">
            {picked
              ? m.world_chooser_connecting()
              : device.kinds.map((k) => ROLE_LABELS[k]()).join(' · ') ||
                ROLE_LABELS[role]()}
          </span>
        </span>
        {picked ? (
          <span
            className="size-5 flex-none animate-spin rounded-full border-2 border-[var(--w-mint)] border-t-transparent"
            aria-hidden
          />
        ) : (
          <SignalBars rssi={device.rssi} />
        )}
      </button>
    </li>
  );
}

/** Rings going out from the role's icon while it listens */
function Radar({ role }: { role: SensorRole }) {
  const look = ROLE_LOOK[role];
  return (
    <div className="relative mx-auto grid size-[132px] place-items-center">
      {[0, 0.55, 1.1].map((delay) => (
        <span
          key={delay}
          className="w-radar absolute inset-0 rounded-full border-2"
          style={{ borderColor: look.color, animationDelay: `${delay}s` }}
          aria-hidden
        />
      ))}
      <IconTile color={look.color} className="relative size-14">
        {look.icon}
      </IconTile>
    </div>
  );
}

function Blocked({ denied }: { denied: boolean }) {
  return (
    <div className="grid justify-items-center gap-3 px-2 py-6 text-center">
      <IconTile color="var(--w-mango)" className="size-14">
        <AlertIcon />
      </IconTile>
      <p className="w-display text-lg font-semibold">
        {denied ? m.world_chooser_denied_title() : m.world_chooser_off_title()}
      </p>
      <p className="max-w-[32ch] text-sm text-[var(--w-text-soft)]">
        {denied ? m.world_chooser_denied() : m.world_chooser_off()}
      </p>
      {denied && (
        <WorldButton
          variant="white"
          size="sm"
          onClick={() => void BleClient.openAppSettings().catch(() => {})}
        >
          {m.world_chooser_open_settings()}
        </WorldButton>
      )}
    </div>
  );
}

/**
 * The device chooser of the iOS and Android apps, where there is no
 * browser to bring one: a sheet listing what it hears for the role, the
 * nearest first, filling as devices wake up. Tapping one connects it; the
 * sensor's card says the rest.
 */
export function DeviceChooserSheet({
  container,
}: {
  container: HTMLElement | null;
}) {
  const state = useDeviceChooser();
  const [helpShown, setHelpShown] = useState(false);
  const role = state?.role ?? null;
  const scanning = state?.phase === 'scanning';
  useEffect(() => {
    setHelpShown(false);
    if (!scanning) return;
    const timer = setTimeout(() => setHelpShown(true), HELP_AFTER_MS);
    return () => clearTimeout(timer);
  }, [role, scanning]);

  return (
    <Dialog.Root
      open={state !== null}
      onOpenChange={(open) => {
        if (!open) deviceChooser.cancel();
      }}
    >
      <Dialog.Portal container={container}>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgb(5_12_52/0.6)]" />
        {state && (
          <Dialog.Content className="w-sheet-in fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[min(86dvh,620px)] w-full max-w-[520px] flex-col overflow-hidden rounded-t-[24px] bg-[var(--w-ink)] pb-[var(--safe-bottom)] text-[var(--w-text)] outline-none md:top-1/2 md:bottom-auto md:-translate-y-1/2 md:rounded-[24px] md:pb-0">
            <header className="flex items-start gap-3 px-5 pt-5 pb-2">
              <div className="min-w-0 flex-1">
                <Dialog.Title className="w-display text-xl font-bold">
                  {HEADINGS[state.role]()}
                </Dialog.Title>
                <Dialog.Description className="text-[13px] text-[var(--w-mute)]">
                  {state.role === 'heartRate'
                    ? m.world_chooser_wake_strap()
                    : m.world_chooser_wake()}
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <WorldButton
                  variant="secondary"
                  size="sm"
                  icon
                  aria-label={m.world_chooser_cancel()}
                >
                  <CloseIcon />
                </WorldButton>
              </Dialog.Close>
            </header>

            {state.phase === 'off' || state.phase === 'denied' ? (
              <Blocked denied={state.phase === 'denied'} />
            ) : (
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 pt-2 pb-5">
                {state.devices.length === 0 ? (
                  <div className="grid gap-4 py-4 text-center">
                    <Radar role={state.role} />
                    <p
                      className="text-sm text-[var(--w-text-soft)]"
                      aria-live="polite"
                    >
                      {m.world_chooser_listening()}
                    </p>
                  </div>
                ) : (
                  <>
                    <p
                      className="flex items-center gap-2 text-[12px] font-semibold tracking-[0.08em] text-[var(--w-mute)] uppercase"
                      aria-live="polite"
                    >
                      {scanning && (
                        <span
                          className="w-live relative ml-1 size-2"
                          aria-hidden
                        />
                      )}
                      {m.world_chooser_nearby({ count: state.devices.length })}
                    </p>
                    <ul className="grid gap-2">
                      {state.devices.map((device) => (
                        <DeviceRow
                          key={device.id}
                          device={device}
                          role={state.role}
                          state={state}
                        />
                      ))}
                    </ul>
                  </>
                )}
                {helpShown && state.devices.length === 0 && (
                  <div className="w-slide-in rounded-[16px] bg-[rgb(238_242_255/0.05)] p-3.5 text-left text-[13px] text-[var(--w-text-soft)]">
                    <p className="w-display mb-1 font-semibold text-[var(--w-text)]">
                      {m.world_chooser_help_title()}
                    </p>
                    <ul className="grid list-disc gap-1 pl-4">
                      <li>{m.world_chooser_help_other_app()}</li>
                      <li>
                        {state.role === 'heartRate'
                          ? m.world_chooser_help_strap()
                          : m.world_chooser_help_pedal()}
                      </li>
                      <li>{m.world_chooser_help_close()}</li>
                    </ul>
                  </div>
                )}
              </div>
            )}
          </Dialog.Content>
        )}
      </Dialog.Portal>
    </Dialog.Root>
  );
}
