import { m } from '@/paraglide/messages';

import {
  type CreateWorkoutStepDto,
  SPORT_TYPE,
  SWIM_DRILL,
  SWIM_EQUIPMENT,
  SWIM_STROKE,
} from '@openathlete/shared';

export const SWIM_STROKE_LABEL: Record<SWIM_STROKE, () => string> = {
  [SWIM_STROKE.FREESTYLE]: m.swim_stroke_freestyle,
  [SWIM_STROKE.BACKSTROKE]: m.swim_stroke_backstroke,
  [SWIM_STROKE.BREASTSTROKE]: m.swim_stroke_breaststroke,
  [SWIM_STROKE.BUTTERFLY]: m.swim_stroke_butterfly,
  [SWIM_STROKE.IM]: m.swim_stroke_im,
  [SWIM_STROKE.RIMO]: m.swim_stroke_rimo,
  [SWIM_STROKE.MIXED]: m.swim_stroke_mixed,
  [SWIM_STROKE.CHOICE]: m.swim_stroke_choice,
};

export const SWIM_DRILL_LABEL: Record<SWIM_DRILL, () => string> = {
  [SWIM_DRILL.KICK]: m.swim_drill_kick,
  [SWIM_DRILL.PULL]: m.swim_drill_pull,
  [SWIM_DRILL.DRILL]: m.swim_drill_technique,
};

export const SWIM_EQUIPMENT_LABEL: Record<SWIM_EQUIPMENT, () => string> = {
  [SWIM_EQUIPMENT.FINS]: m.swim_equipment_fins,
  [SWIM_EQUIPMENT.KICKBOARD]: m.swim_equipment_kickboard,
  [SWIM_EQUIPMENT.PADDLES]: m.swim_equipment_paddles,
  [SWIM_EQUIPMENT.PULL_BUOY]: m.swim_equipment_pull_buoy,
  [SWIM_EQUIPMENT.SNORKEL]: m.swim_equipment_snorkel,
};

/** "Breaststroke · Kick · Fins", empty outside a swim */
export function describeSwim(
  step: Pick<
    CreateWorkoutStepDto,
    'swimStroke' | 'swimDrill' | 'swimEquipment'
  >,
  sport: SPORT_TYPE | undefined,
): string {
  if (sport !== SPORT_TYPE.SWIMMING) return '';
  return [
    step.swimStroke && SWIM_STROKE_LABEL[step.swimStroke](),
    step.swimDrill && SWIM_DRILL_LABEL[step.swimDrill](),
    step.swimEquipment && SWIM_EQUIPMENT_LABEL[step.swimEquipment](),
  ]
    .filter(Boolean)
    .join(' · ');
}
