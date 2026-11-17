import { Button } from '@/components/ui/button';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import {
  Activity,
  Bike,
  Gauge,
  HeartPulse,
  Loader2,
  X,
  Zap,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';

import type { SensorSlot } from '../devices/sensor-hub';
import type { SensorRole } from '../devices/transport';
import { sensorHub, useHub } from '../hub';
import type { WorldWorkout } from '../use-world-workout';
import { formatClock } from './format';

const ROLES: { role: SensorRole; icon: ReactNode; label: () => string }[] = [
  { role: 'trainer', icon: <Bike />, label: m.world_role_trainer },
  { role: 'power', icon: <Zap />, label: m.world_role_power },
  { role: 'cadence', icon: <Gauge />, label: m.world_role_cadence },
  { role: 'heartRate', icon: <HeartPulse />, label: m.world_role_heart_rate },
];

function slotError(slot: SensorSlot): string {
  if (slot.error === 'tacx-fec') return m.world_unsupported_tacx();
  if (slot.error === 'no-service') return m.world_unsupported_device();
  return m.world_connect_failed();
}

function liveValue(
  role: SensorRole,
  metrics: ReturnType<typeof useHub>['metrics'],
) {
  if (role === 'heartRate')
    return metrics.heartRateBpm !== null ? `${metrics.heartRateBpm} bpm` : null;
  if (role === 'cadence')
    return metrics.cadenceRpm !== null
      ? `${Math.round(metrics.cadenceRpm)} rpm`
      : null;
  return metrics.powerW !== null ? `${metrics.powerW} W` : null;
}

function SensorTile({ role, icon, label }: (typeof ROLES)[number]) {
  const { slots, metrics, control } = useHub();
  const slot = slots[role];
  const connected = slot.status === 'connected';
  const busy = slot.status === 'connecting' || slot.status === 'reconnecting';
  const value = connected ? liveValue(role, metrics) : null;

  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-xl border border-white/10 bg-white/5 p-4 backdrop-blur',
        connected && 'border-emerald-400/40 bg-emerald-400/10',
        slot.status === 'error' && 'border-red-400/40',
      )}
    >
      <div className="flex items-center gap-3">
        <span className="text-white/70 [&_svg]:size-5">{icon}</span>
        <span className="font-medium">{label()}</span>
        {value && (
          <span className="ml-auto font-mono text-lg tabular-nums">
            {value}
          </span>
        )}
      </div>
      <div className="min-h-5 text-sm text-white/60">
        {busy && (
          <span className="flex items-center gap-2">
            <Loader2 className="size-4 animate-spin" />
            {slot.status === 'connecting'
              ? m.world_connecting()
              : m.world_reconnecting()}
          </span>
        )}
        {connected && (slot.name ?? '')}
        {connected && role === 'trainer' && !control && (
          <span className="block text-amber-300">
            {m.world_trainer_read_only()}
          </span>
        )}
        {slot.status === 'error' && (
          <span className="text-red-300">{slotError(slot)}</span>
        )}
      </div>
      {connected ? (
        <Button
          type="button"
          variant="ghost"
          className="text-white/70 hover:bg-white/10 hover:text-white"
          onClick={() => sensorHub.disconnect(role)}
        >
          {m.world_disconnect()}
        </Button>
      ) : (
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => void sensorHub.connect(role)}
        >
          {m.world_connect()}
        </Button>
      )}
    </div>
  );
}

/** First screen of World: the sensors, as in a trainer app's pairing screen */
export function PairingScreen({
  workout,
  requestedWorkout,
  onRide,
  onExit,
}: {
  workout: WorldWorkout | null;
  /** A session was asked for in the URL, found or not */
  requestedWorkout: boolean;
  onRide: () => void;
  onExit: () => void;
}) {
  const { slots } = useHub();
  const [available, setAvailable] = useState<boolean | null>(null);

  useEffect(() => {
    void sensorHub.isAvailable().then(setAvailable);
  }, [slots]);

  const canRide =
    slots.trainer.status === 'connected' || slots.power.status === 'connected';

  return (
    <div className="flex min-h-dvh flex-col bg-[radial-gradient(ellipse_at_top,var(--world-dusk),var(--world-night)_70%)] text-white">
      <header className="flex items-center gap-3 px-6 pt-[calc(var(--safe-top)+1.25rem)]">
        <Activity className="size-5 text-emerald-300" />
        <span className="font-semibold tracking-tight">{m.world_title()}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="ml-auto text-white/70 hover:bg-white/10 hover:text-white"
          aria-label={m.world_exit()}
          onClick={onExit}
        >
          <X />
        </Button>
      </header>
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 p-6">
        <div>
          <h1 className="text-2xl font-semibold">
            {m.world_pairing_heading()}
          </h1>
          <p className="mt-1 text-white/60">{m.world_pairing_hint()}</p>
        </div>
        {available === false ? (
          <div className="rounded-xl border border-amber-300/30 bg-amber-300/10 p-4">
            <p className="font-medium">
              {m.world_bluetooth_unavailable_title()}
            </p>
            <p className="mt-1 text-sm text-white/70">
              {m.world_bluetooth_unavailable()}
            </p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {ROLES.map((tile) => (
              <SensorTile key={tile.role} {...tile} />
            ))}
          </div>
        )}
        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <p className="font-medium">
            {workout
              ? m.world_workout_session({ name: workout.name })
              : m.world_free_ride()}
          </p>
          {workout && workout.plan.timedSeconds > 0 && (
            <p className="mt-1 font-mono text-sm text-white/60">
              {formatClock(workout.plan.timedSeconds)}
            </p>
          )}
          {((workout && !workout.plan.hasPower) ||
            (requestedWorkout && !workout)) && (
            <p className="mt-1 text-sm text-amber-200">
              {m.world_workout_unavailable()}
            </p>
          )}
        </div>
        <div className="flex flex-col items-center gap-2">
          <Button
            type="button"
            size="lg"
            className="min-w-48 bg-emerald-400 text-[var(--world-night)] hover:bg-emerald-300"
            disabled={!canRide}
            onClick={onRide}
          >
            {m.world_ride()}
          </Button>
          {!canRide && (
            <p className="text-sm text-white/50">{m.world_need_power()}</p>
          )}
        </div>
      </main>
    </div>
  );
}
