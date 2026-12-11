import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';

import { TRAINING_ZONE_TYPE } from '@openathlete/shared';

import type { BuilderEnv } from './use-builder-env';

const LABEL: Record<TRAINING_ZONE_TYPE, () => string> = {
  [TRAINING_ZONE_TYPE.HEARTRATE]: () => m.builder_zone_type_heartrate(),
  [TRAINING_ZONE_TYPE.PACE]: () => m.builder_zone_type_pace(),
  [TRAINING_ZONE_TYPE.POWER]: () => m.builder_zone_type_power(),
};

/**
 * Which zones the zone rows offer, for an athlete with zones of several
 * types for the sport: heart rate, pace or power. Nothing otherwise.
 */
export function ZoneTypeSwitch({
  env,
  className,
}: {
  env: Pick<BuilderEnv, 'zoneType' | 'zoneTypes' | 'setZoneType'>;
  className?: string;
}) {
  if (env.zoneTypes.length < 2) return null;
  return (
    <div
      className={cn(
        'inline-flex shrink-0 rounded-lg bg-muted p-0.5',
        className,
      )}
      role="radiogroup"
      aria-label={m.builder_zone_type()}
      data-zone-type-switch
    >
      {env.zoneTypes.map((type) => (
        <button
          key={type}
          type="button"
          role="radio"
          aria-checked={env.zoneType === type}
          onClick={() => env.setZoneType(type)}
          className={cn(
            'h-8 rounded-md px-3 text-xs font-medium text-muted-foreground',
            env.zoneType === type && 'bg-background text-foreground shadow-sm',
          )}
          data-zone-type={type}
        >
          {LABEL[type]()}
        </button>
      ))}
    </div>
  );
}
