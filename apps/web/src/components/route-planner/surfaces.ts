import { m } from '@/paraglide/messages';

import type { SurfaceGroup } from '@openathlete/shared';

/** The same colour on the map, in the bar and beside the name */
export const SURFACE_STYLES: Record<
  SurfaceGroup,
  { label: () => string; line: string; fill: string }
> = {
  paved: {
    label: m.route_plan_surface_paved,
    line: 'stroke-chart-2',
    fill: 'bg-chart-2',
  },
  cobble: {
    label: m.route_plan_surface_cobble,
    line: 'stroke-chart-6',
    fill: 'bg-chart-6',
  },
  gravel: {
    label: m.route_plan_surface_gravel,
    line: 'stroke-chart-1',
    fill: 'bg-chart-1',
  },
  nature: {
    label: m.route_plan_surface_nature,
    line: 'stroke-chart-5',
    fill: 'bg-chart-5',
  },
  other: {
    label: m.route_plan_surface_other,
    line: 'stroke-chart-3',
    fill: 'bg-chart-3',
  },
  unknown: {
    label: m.route_plan_surface_unknown,
    line: 'stroke-chart-7',
    fill: 'bg-chart-7',
  },
};
