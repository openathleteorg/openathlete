import { m } from '@/paraglide/messages';

import type { WorldItem, WorldItemKind } from '@openathlete/shared';

import type { RiderLook } from '../../rider/look';

export const DESIGN_LABELS: Record<RiderLook['design'], () => string> = {
  plain: m.world_rider_design_plain,
  band: m.world_rider_design_band,
  stripes: m.world_rider_design_stripes,
  sash: m.world_rider_design_sash,
  hoops: m.world_rider_design_hoops,
  dots: m.world_rider_design_dots,
  gradient: m.world_rider_design_gradient,
  panels: m.world_rider_design_panels,
};

export const HELMET_STYLE_LABELS: Record<
  RiderLook['helmetStyle'],
  () => string
> = {
  road: m.world_rider_helmet_road,
  classic: m.world_rider_helmet_classic,
  aero: m.world_rider_helmet_aero,
};

export const FRAME_LABELS: Record<RiderLook['frame'], () => string> = {
  aero: m.world_rider_frame_aero,
  endurance: m.world_rider_frame_endurance,
  classic: m.world_rider_frame_classic,
  gravel: m.world_rider_frame_gravel,
  climber: m.world_rider_frame_climber,
};

export const WHEEL_LABELS: Record<RiderLook['wheels'], () => string> = {
  deep: m.world_rider_wheels_deep,
  shallow: m.world_rider_wheels_shallow,
  mid: m.world_rider_wheels_mid,
  spoked: m.world_rider_wheels_spoked,
  disc: m.world_rider_wheels_disc,
};

const KIND_LABELS: Record<WorldItemKind, () => string> = {
  jersey: m.world_item_jersey,
  design: m.world_item_design,
  helmet: m.world_item_helmet,
  helmetStyle: m.world_item_helmet_style,
  bike: m.world_item_bike,
  frame: m.world_item_frame,
  wheels: m.world_item_wheels,
};

/** An item's own name: a style's, or its kind's for a colour */
export function itemName(item: WorldItem) {
  const labels: Partial<Record<WorldItemKind, Record<string, () => string>>> = {
    design: DESIGN_LABELS,
    helmetStyle: HELMET_STYLE_LABELS,
    frame: FRAME_LABELS,
    wheels: WHEEL_LABELS,
  };
  const style = labels[item.kind]?.[String(item.value)];
  return style
    ? `${KIND_LABELS[item.kind]()} · ${style()}`
    : KIND_LABELS[item.kind]();
}
