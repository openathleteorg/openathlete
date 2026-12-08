import { m } from '@/paraglide/messages';

import type { IslandRoute } from '../island/routes';

/** A route's name, from its Paraglide key */
export const routeName = (route: IslandRoute) =>
  (m as unknown as Record<string, (() => string) | undefined>)[
    route.definition.nameKey
  ]?.() ?? route.id;

/** What a route is for, as a short label */
export const routeKind = (route: IslandRoute): string =>
  ({
    flat: m.world_route_kind_flat,
    rolling: m.world_route_kind_rolling,
    climb: m.world_route_kind_climb,
    epic: m.world_route_kind_epic,
    gravel: m.world_route_kind_gravel,
  })[route.definition.kind]();

export const routeTone = (route: IslandRoute) =>
  (
    ({
      flat: 'sky',
      rolling: 'mint',
      climb: 'mango',
      epic: 'rose',
      gravel: 'neutral',
    }) as const
  )[route.definition.kind];
