import { useGetMyEquipmentQuery } from '@/api/equipment';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { formatNumber } from '@/utils/number-format';

import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';

interface P {
  /** The bike or shoes of the activity, shown first */
  equipmentId: number | null;
  /** Every equipment carried, when the event was read with the include */
  equipmentIds?: number[];
}

export function EquipmentStat({ equipmentId, equipmentIds }: P) {
  const units = useUnits();
  const { data: equipment = [] } = useGetMyEquipmentQuery();
  const ids = [...new Set([equipmentId, ...(equipmentIds ?? [])])];
  const items = ids
    .map((id) => equipment.find((e) => e.equipmentId === id))
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
  const [primary, ...rest] = items;

  if (!primary) return null;

  return (
    <Popover>
      <PopoverTrigger className="text-left">
        <div className="text-sm font-semibold">{m.equipment()}</div>
        <div>
          {primary.name}
          {rest.length > 0 ? ` +${rest.length}` : ''}
        </div>
      </PopoverTrigger>
      <PopoverContent>
        <div className="space-y-2">
          {items.map((item) => (
            <div key={item.equipmentId}>
              {item.name}:{' '}
              <span className="text-muted-foreground text-sm">
                {formatNumber(units.distanceValue(item.totalDistance), 1)}{' '}
                {units.distanceLabel}
              </span>
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
