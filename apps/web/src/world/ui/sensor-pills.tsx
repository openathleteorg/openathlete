import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';

import type { SensorRole } from '../devices/transport';
import { useHub } from '../hub';
import { ROLE_LABELS } from './role-labels';

const ROLES: SensorRole[] = ['trainer', 'power', 'cadence', 'heartRate'];

/** The sensors at a glance: a green dot, and the rider knows they can go */
export function SensorPills({ className }: { className?: string }) {
  const { slots } = useHub();
  return (
    <ul className={cn('flex flex-wrap items-center gap-2', className)}>
      {ROLES.map((role) => {
        const slot = slots[role];
        const connected = slot.status === 'connected';
        const busy =
          slot.status === 'connecting' || slot.status === 'reconnecting';
        return (
          <li
            key={role}
            className="flex items-center gap-2 rounded-full bg-[var(--w-panel)] px-3 py-1.5 text-[13px] font-semibold"
          >
            <span
              aria-hidden
              className={cn(
                'size-2 rounded-full',
                connected
                  ? 'bg-[var(--w-mint)]'
                  : busy
                    ? 'bg-[var(--w-mango)]'
                    : 'bg-[var(--w-dim)]',
              )}
            />
            <span className={cn(!connected && 'text-[var(--w-mute)]')}>
              {connected && slot.name ? slot.name : ROLE_LABELS[role]()}
            </span>
            <span className="sr-only">
              {connected ? m.world_sensor_connected() : m.world_sensor_off()}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
