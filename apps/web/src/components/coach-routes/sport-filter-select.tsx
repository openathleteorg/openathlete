import { m } from '@/paraglide/messages';
import { sportTypeLabelMap } from '@/utils/label-map/core';

import {
  ROUTE_SPORTS,
  ROUTE_SPORT_GROUPS,
  type RouteSport,
  type RouteSportGroup,
} from '@openathlete/shared';

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import type { SportFilter } from './sport-filter';

const ALL = 'all';
const ALL_GROUPS = Object.keys(ROUTE_SPORT_GROUPS) as RouteSportGroup[];
// A group and a sport can share a name
const groupValue = (group: RouteSportGroup) => `group:${group}`;
const groupLabel: Record<RouteSportGroup, () => string> = {
  RUNNING: () => m.statistics_group_running(),
  CYCLING: () => m.statistics_group_cycling(),
  SKIING: () => m.statistics_group_skiing(),
};

type Props = {
  value: SportFilter;
  onChange: (filter: SportFilter) => void;
  groups?: RouteSportGroup[];
};

/** Every sport with routes, a group of them, or one */
export function SportFilterSelect({
  value,
  onChange,
  groups = ALL_GROUPS,
}: Props) {
  return (
    <Select
      value={value.sport ?? (value.group ? groupValue(value.group) : ALL)}
      onValueChange={(next) =>
        onChange({
          sport: ROUTE_SPORTS.find((sport) => sport === next),
          group: ALL_GROUPS.find((group) => groupValue(group) === next),
        })
      }
    >
      <SelectTrigger
        className="min-h-11"
        aria-label={m.sport()}
        data-route-sport-filter
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{m.statistics_all_sports()}</SelectItem>
        {groups.map((group) => (
          <SelectGroup key={group}>
            <SelectItem value={groupValue(group)}>
              {groupLabel[group]()}
            </SelectItem>
            {ROUTE_SPORT_GROUPS[group].map((sport: RouteSport) => (
              <SelectItem key={sport} value={sport} className="pl-6">
                {sportTypeLabelMap[sport]}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
