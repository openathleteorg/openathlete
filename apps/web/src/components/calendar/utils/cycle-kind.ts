import { m } from '@/paraglide/messages';
import { sportTypeLabelMap } from '@/utils/label-map/core';
import {
  Bandage,
  CalendarOff,
  CalendarRange,
  LucideIcon,
  Plane,
  Thermometer,
} from 'lucide-react';

import { CYCLE_KIND, Cycle, SPORT_TYPE } from '@openathlete/shared';

export const cycleKindLabel: Record<CYCLE_KIND, () => string> = {
  [CYCLE_KIND.TRAINING]: m.cycle_kind_training,
  [CYCLE_KIND.TRAVEL]: m.cycle_kind_travel,
  [CYCLE_KIND.ILLNESS]: m.cycle_kind_illness,
  [CYCLE_KIND.INJURY]: m.cycle_kind_injury,
  [CYCLE_KIND.UNAVAILABLE]: m.cycle_kind_unavailable,
};

export const cycleKindIcon: Record<CYCLE_KIND, LucideIcon> = {
  [CYCLE_KIND.TRAINING]: CalendarRange,
  [CYCLE_KIND.TRAVEL]: Plane,
  [CYCLE_KIND.ILLNESS]: Thermometer,
  [CYCLE_KIND.INJURY]: Bandage,
  [CYCLE_KIND.UNAVAILABLE]: CalendarOff,
};

/** A period the athlete cannot train, or in some sports only */
export const isUnavailableKind = (kind: `${CYCLE_KIND}` | null | undefined) =>
  !!kind && kind !== CYCLE_KIND.TRAINING;

/** Periods without training are hatched grey, whatever their colour */
export const cycleBackground = (cycle: {
  kind?: `${CYCLE_KIND}` | null;
  color?: string | null;
}) =>
  isUnavailableKind(cycle.kind)
    ? 'repeating-linear-gradient(135deg, #6b7280 0 6px, #8b93a1 6px 12px)'
    : cycle.color || '#3b82f6';

export const sportNames = (sports: readonly `${SPORT_TYPE}`[]) =>
  sports.map((sport) => sportTypeLabelMap[sport as SPORT_TYPE]).join(', ');

/** "Still possible: Running, Strength", for a period that leaves some */
export const possibleSportsText = (cycle: Pick<Cycle, 'allowedSports'>) =>
  // A period cached before the field existed has none
  cycle.allowedSports?.length
    ? m.cycle_possible_sports({ sports: sportNames(cycle.allowedSports) })
    : null;
