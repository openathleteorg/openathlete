import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import { type ReactNode, useEffect, useState } from 'react';

import { WorldLogo } from '../brand/world-logo';
import type { SensorSlot } from '../devices/sensor-hub';
import type { SensorRole } from '../devices/transport';
import { sensorHub, useHub } from '../hub';
import type { WorldWorkout } from '../use-world-workout';
import { Chip, IconTile, WorldButton } from './kit';
import {
  AlertIcon,
  ArrowIcon,
  BackIcon,
  BikeIcon,
  BoltIcon,
  CrankIcon,
  HeartIcon,
} from './kit/icons';
import { ROLE_LABELS } from './role-labels';

const CARDS: {
  role: SensorRole;
  icon: ReactNode;
  color: string;
  unit: string;
}[] = [
  { role: 'trainer', icon: <BikeIcon />, color: 'var(--w-mint)', unit: 'W' },
  { role: 'power', icon: <BoltIcon />, color: 'var(--w-mango)', unit: 'W' },
  { role: 'cadence', icon: <CrankIcon />, color: 'var(--w-sun)', unit: 'rpm' },
  {
    role: 'heartRate',
    icon: <HeartIcon />,
    color: 'var(--w-rose)',
    unit: 'bpm',
  },
];

/** The control protocols, named: the rider knows then their trainer is driven */
const PROTOCOL_NAMES: Partial<
  Record<NonNullable<SensorSlot['protocol']>, string>
> = {
  ftms: 'FTMS',
  'fe-c': 'FE-C',
  wahoo: 'Wahoo',
};

function slotError(slot: SensorSlot): string {
  if (slot.error === 'no-service') return m.world_unsupported_device();
  if (slot.error === 'disconnected') return m.world_sensor_lost();
  if (slot.error === 'unsupported')
    return m.world_bluetooth_unsupported_title();
  return m.world_connect_failed();
}

/** What to do with a sensor not connected yet */
function idleHint(role: SensorRole, trainerConnected: boolean): string {
  if (role === 'trainer') return m.world_hint_trainer();
  if (role === 'power')
    return trainerConnected
      ? m.world_hint_power_optional()
      : m.world_hint_power();
  if (role === 'cadence')
    return trainerConnected
      ? m.world_hint_cadence_optional()
      : m.world_hint_cadence();
  return m.world_hint_heart_rate();
}

function liveValue(
  role: SensorRole,
  metrics: ReturnType<typeof useHub>['metrics'],
): number | null {
  if (role === 'heartRate') return metrics.heartRateBpm;
  if (role === 'cadence')
    return metrics.cadenceRpm !== null ? Math.round(metrics.cadenceRpm) : null;
  return metrics.powerW;
}

function SensorCard({ role, icon, color, unit }: (typeof CARDS)[number]) {
  const { slots, metrics, control } = useHub();
  const slot = slots[role];
  const connected = slot.status === 'connected';
  const searching = slot.status === 'connecting';
  const reconnecting = slot.status === 'reconnecting';
  const value = connected ? liveValue(role, metrics) : null;
  const label = ROLE_LABELS[role]();
  const titleId = `world-sensor-${role}`;

  let who: ReactNode;
  if (connected)
    who = [slot.name, slot.protocol && PROTOCOL_NAMES[slot.protocol]]
      .filter(Boolean)
      .join(' · ');
  else if (searching) who = m.world_searching_hint();
  else if (reconnecting) who = slot.name ?? m.world_reconnecting();
  else if (slot.status === 'error')
    who = <span className="text-[var(--w-rose)]">{slotError(slot)}</span>;
  else who = idleHint(role, slots.trainer.status === 'connected');

  let state: ReactNode;
  if (connected && role === 'trainer' && control?.erg)
    state = (
      <Chip tone="mint" dot>
        {m.world_erg_ready()}
      </Chip>
    );
  else if (connected && role === 'trainer' && !control)
    state = (
      <Chip tone="mango" dot>
        {m.world_read_only()}
      </Chip>
    );
  else if (connected)
    state = (
      <Chip tone="mint" dot>
        {m.world_sensor_connected()}
      </Chip>
    );
  else if (searching)
    state = (
      <Chip tone="mango" dot>
        {m.world_searching()}
      </Chip>
    );
  else if (reconnecting)
    state = (
      <Chip tone="mango" dot>
        {m.world_reconnecting()}
      </Chip>
    );
  else
    state = (
      <WorldButton
        variant="white"
        size="sm"
        aria-describedby={titleId}
        onClick={() => void sensorHub.connect(role)}
      >
        {slot.status === 'error' ? m.world_retry() : m.world_connect()}
      </WorldButton>
    );

  return (
    <section
      className="w-card relative flex flex-col p-[18px]"
      data-connected={connected || undefined}
      aria-labelledby={titleId}
    >
      {connected && (
        <span className="w-live absolute top-[18px] right-[18px]" aria-hidden />
      )}
      <IconTile
        color={color}
        className={cn((searching || reconnecting) && 'w-breathe')}
      >
        {icon}
      </IconTile>
      <h2 id={titleId} className="w-display mt-3 text-base font-semibold">
        {label}
      </h2>
      <p className="min-h-[2.6em] text-[12.5px] leading-snug text-[var(--w-mute)]">
        {who}
      </p>
      <p
        className={cn(
          'w-display mt-2 text-[34px] leading-none font-bold',
          value === null && 'text-[var(--w-dim)]',
        )}
        aria-live="off"
      >
        {value ?? '–'}
        {value !== null && (
          <small className="ml-1 font-[family-name:var(--w-font)] text-[13px] font-medium text-[var(--w-mute)]">
            {unit}
          </small>
        )}
      </p>
      <div className="mt-4 flex min-h-10 flex-wrap items-center gap-2">
        {state}
        {connected && (
          <WorldButton
            variant="ghost"
            size="sm"
            className="ml-auto"
            aria-describedby={titleId}
            onClick={() => sensorHub.disconnect(role)}
          >
            {m.world_disconnect()}
          </WorldButton>
        )}
      </div>
    </section>
  );
}

/**
 * The sensors, one card per role. Each shows its live value as soon as it
 * connects: the rider sees it works before setting off.
 */
export function PairingScreen({
  workout,
  workoutUnavailable,
  onRide,
  onBack,
}: {
  workout: WorldWorkout | null;
  /** A session was asked for but World cannot drive it */
  workoutUnavailable: boolean;
  onRide: () => void;
  onBack: () => void;
}) {
  const { slots } = useHub();
  const [available, setAvailable] = useState<boolean | null>(null);

  useEffect(() => {
    void sensorHub.isAvailable().then(setAvailable);
  }, []);

  const canRide =
    slots.trainer.status === 'connected' || slots.power.status === 'connected';
  const cadenceFromTrainer =
    slots.trainer.status === 'connected' &&
    slots.cadence.status !== 'connected';

  return (
    <div className="absolute inset-0 z-10 flex flex-col gap-6 overflow-y-auto bg-[rgb(5_12_52/0.55)] px-[clamp(16px,2.4vw,40px)] pt-[calc(var(--safe-top)+20px)] pb-[calc(var(--safe-bottom)+20px)]">
      <header className="flex flex-wrap items-center gap-3">
        <WorldButton
          variant="secondary"
          size="sm"
          icon
          aria-label={m.world_back()}
          onClick={onBack}
        >
          <BackIcon />
        </WorldButton>
        <WorldLogo variant="horizontal" className="w-[min(200px,48vw)]" />
        <Chip tone={workout ? 'solid' : 'sky'} className="sm:ml-3">
          {workout
            ? m.world_workout_session({ name: workout.name })
            : m.world_free_ride()}
        </Chip>
      </header>

      <h1 className="w-display text-[30px] font-bold">
        {m.world_pairing_heading()}
      </h1>

      {workoutUnavailable && (
        <p className="flex items-center gap-2 text-sm text-[var(--w-mango)]">
          <AlertIcon className="size-4 flex-none" />
          {m.world_workout_unavailable()}
        </p>
      )}

      {available === false ? (
        <div className="w-panel max-w-xl p-5">
          <p className="w-display text-lg font-semibold">
            {sensorHub.transportKind === 'native'
              ? m.world_bluetooth_unsupported_title()
              : m.world_bluetooth_unavailable_title()}
          </p>
          <p className="mt-1 text-sm text-[var(--w-text-soft)]">
            {sensorHub.transportKind === 'native'
              ? m.world_bluetooth_unsupported()
              : m.world_bluetooth_unavailable()}
          </p>
        </div>
      ) : (
        <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
          {CARDS.map((card) => (
            <SensorCard key={card.role} {...card} />
          ))}
        </div>
      )}

      <footer className="mt-auto flex flex-wrap items-center gap-4">
        <p className="text-[13.5px] text-[var(--w-text-soft)]">
          {canRide
            ? cadenceFromTrainer
              ? m.world_cadence_from_trainer()
              : m.world_pairing_hint()
            : m.world_need_power()}
        </p>
        <WorldButton
          size="lg"
          echo={canRide}
          className="sm:ml-auto"
          disabled={!canRide}
          onClick={onRide}
        >
          {m.world_enter()}
          <ArrowIcon />
        </WorldButton>
      </footer>
    </div>
  );
}
